// main.ts
import { app, BrowserWindow, ipcMain, Menu, dialog, clipboard } from 'electron';
import {
  Client, McpServersConfig, HttpClient,
  ListToolsResultSchema, CallToolResultSchema,
  ListPromptsResultSchema, GetPromptResultSchema,
  ListResourcesResultSchema, ReadResourceResultSchema, ListResourceTemplatesResultSchema
} from './types.js';
import { initializeClient, manageRequests } from './client.js';

import notifier from 'node-notifier';

import { npmRegistry } from '../lib/repo/internal_repo.js';
import * as skillEngine from './skills/engine.js';
import * as workflowStore from './skills/workflow-store.js';
import * as workflowRunner from './skills/workflow-runner.js';
import * as workspaceStore from './workspaces/workspace-store.js';
import { validatePath as validateWorkspacePath, getDefaultPath } from './workspaces/path-validator.js';
import * as fileService from './workspaces/file-service.js';
import * as gitService from './workspaces/git-service.js';
import * as fileOpsService from './workspaces/file-ops-service.js';
// @ts-ignore
import * as fileWatcherService from './workspaces/file-watcher-service.js';
// @ts-ignore
import * as workspaceLibraryScanner from './workspaces/workspace-library-scanner.js';
import * as memoryStore from './self-evolution/memory-store.js';
import { convertDocumentToMarkdown } from './document-converter.js';
import { initializeMcpServers, getMcpServersDir, BUILTIN_SERVERS } from './mcp-manager.js';
// @ts-ignore
import { LSPProcessManager, LSP_SERVER_STATUS } from './lsp/lsp-process-manager.js';
// @ts-ignore
import { LSPConfigPersistence } from './lsp/lsp-config-persistence.js';
// @ts-ignore
import { LSPPluginPackManager } from './lsp/lsp-plugin-pack-manager.js';
// @ts-ignore
import { detect as detectLspServers } from './lsp/lsp-detector.js';

import path from 'path';
import os from 'os';
import * as fs from 'node:fs';
import { dirname } from 'path';
import { fileURLToPath } from 'url';
import { readFileSync, writeFileSync } from 'fs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

let appPath;

if (app.isPackaged) {
  // Electron Packaged
  appPath = path.dirname(process.execPath);
} else {
  // Dev - config.json is in dist/main/ (same directory as compiled main.js)
  appPath = __dirname;
}

const configPath = path.join(appPath, 'config.json');

console.log('Current Path:', appPath);
console.log('Config Path:', configPath);


const preloadPath = path.resolve(__dirname, '..', 'preload', 'preload.js');
const indexPath = path.resolve(__dirname, '..', 'renderer', 'index.html');

interface ClientObj {
  name: string;
  client: Client | HttpClient;
  capabilities: Record<string, any> | undefined;
  serverConfig?: Record<string, any>;
}

function readConfig(configPath: string): McpServersConfig | null {
  try {
    const config = readFileSync(configPath, 'utf8');
    const parsed = JSON.parse(config);
    if (parsed && parsed.mcpServers) {
      const currentPlatform = os.platform();
      const configDir = path.dirname(configPath);
      const filtered: Record<string, any> = {};
      for (const [name, serverConfig] of Object.entries(parsed.mcpServers)) {
        const cfg = serverConfig as Record<string, any>;
        if (cfg.platform && cfg.platform !== currentPlatform) {
          console.log(`Skipping MCP server "${name}": platform "${cfg.platform}" does not match current "${currentPlatform}"`);
          continue;
        }
        if (cfg.args && Array.isArray(cfg.args)) {
          cfg.args = cfg.args.map((arg: string) => {
            if (typeof arg === 'string' && arg.startsWith('./mcp-builtin/')) {
              const packagedPath = path.resolve(configDir, arg);
              if (fs.existsSync(packagedPath)) {
                return packagedPath;
              }
              const devPath = path.resolve(configDir, '..', arg);
              if (fs.existsSync(devPath)) {
                return devPath;
              }
              return packagedPath;
            }
            return arg;
          });
        }
        filtered[name] = cfg;
      }
      parsed.mcpServers = filtered;
    }
    return parsed;
  } catch (error) {
    console.error('Error reading config file:', error);
    return null;
  }
}

function saveConfig(configPath: string, config: McpServersConfig): boolean {
  try {
    writeFileSync(configPath, JSON.stringify(config, null, 2), 'utf8');
    console.log('Config saved successfully:', configPath);
    return true;
  } catch (error) {
    console.error('Error saving config file:', error);
    return false;
  }
}

function cleanServerConfig(config: any): any {
  const cleaned = { ...config };
  delete cleaned.type;
  delete cleaned.platform;
  return cleaned;
}

async function initClient(): Promise<ClientObj[]> {
  const config = readConfig(configPath);
  if (config && config.mcpServers && Object.keys(config.mcpServers).length > 0) {
    console.log('Config loaded:', config);

    try {
      const results = await Promise.allSettled(
        Object.entries(config.mcpServers).map(([name, serverConfig]) => {
          console.log(`Initializing client for ${name} with config:`, serverConfig);

          const timeoutPromise = new Promise<Client | HttpClient>((resolve, reject) => {
            setTimeout(() => {
              reject(new Error(`Initialization of client for ${name} timed out after 30 seconds`));
            }, 30000);
          });

          return Promise.race([
            initializeClient(name, serverConfig),
            timeoutPromise,
          ])
            .then(client => {
              console.log(`${name} initialized.`);
              const capabilities = client.getServerCapabilities();
              return { name, client, capabilities, serverConfig } as ClientObj;
            })
            .catch(err => {
              console.error(`Client ${name} failed to initialize:`, err?.message);
              throw err;
            });
        })
      );

      const clients = results
        .filter(r => r.status === 'fulfilled')
        .map(r => (r as PromiseFulfilledResult<ClientObj>).value);

      const failed = results.filter(r => r.status === 'rejected').length;

      console.log('All clients attempted. Success:', clients.length, 'Failed:', failed);

      const localServers = clients.filter(c => c.client instanceof Client).length;
      const httpServers = clients.filter(c => c.client instanceof HttpClient).length;

      if (clients.length > 0) {
        notifier.notify({
          appID: 'CUIGUO',
          title: "MCP Servers are ready",
          message: `${localServers} local, ${httpServers} HTTP servers initialized${failed ? `, ${failed} failed` : ''}.`
        });
      } else {
        notifier.notify({
          appID: 'CUIGUO',
          title: 'Client initialization failed',
          message: 'All MCP server initializations failed.'
        });
      }

      return clients;
    } catch (error) {
      console.error('Error during client initialization:', error?.message);
      notifier.notify({
        appID: 'CUIGUO',
        title: 'Client initialization failed',
        message: "Cannot start with current config, " + error?.message,
      });
      return [];
    }
  } else {
    console.log('NO clients configured.');
    notifier.notify({
      appID: 'CUIGUO',
      title: 'NO clients configured',
      message: "NO MCP servers in config.json. You can add them dynamically through the UI.",
    });
    return [];
  }
}

async function createWindow() {
  const mainWindow = new BrowserWindow({
    width: 1920,
    height: 1080,
    frame: false,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: preloadPath
    }
  });

  mainWindow.loadFile(indexPath);
  mainWindowRef = mainWindow;

  // 添加 F12 和 Ctrl+Shift+I 快捷键打开开发者工具
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.key === 'F12' || (input.control && input.shift && input.key === 'I')) {
      if (mainWindow.webContents.isDevToolsOpened()) {
        mainWindow.webContents.closeDevTools();
      } else {
        mainWindow.webContents.openDevTools();
      }
    }
  });

  Menu.setApplicationMenu(null);

  // You can uncomment the following line to enable DevTools permanently.
  // mainWindow.webContents.openDevTools();
}

// ==========================================================================
// 窗口控制 IPC 通道注册
// ==========================================================================
function registerWindowControlHandlers() {
  ipcMain.handle('window:minimize', () => {
    const win = BrowserWindow.getFocusedWindow();
    if (win) win.minimize();
  });

  ipcMain.handle('window:maximize', () => {
    const win = BrowserWindow.getFocusedWindow();
    if (!win) return;
    if (win.isMaximized()) {
      win.unmaximize();
    } else {
      win.maximize();
    }
  });

  ipcMain.handle('window:close', () => {
    const win = BrowserWindow.getFocusedWindow();
    if (win) win.close();
  });
}

// 创建 内部npm仓库管理器 窗口
async function createRegistryWindow() {
  const registryWindow = new BrowserWindow({
    width: 900,
    height: 700,
    title: '插件管理',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: preloadPath
    }
  });

  const registryManagerPath = path.resolve(__dirname, '..', 'renderer', 'registry-manager.html');
  registryWindow.loadFile(registryManagerPath);

  // 可选：打开开发者工具
  // registryWindow.webContents.openDevTools();
}

let features: any[] = [];
let mainWindowRef: BrowserWindow | null = null;
const activeClients = new Map<string, Client | HttpClient>();

const lspProcessManager = new LSPProcessManager();
const lspConfigPersistence = new LSPConfigPersistence();
const lspPluginPackManager = new LSPPluginPackManager(lspProcessManager);

// Register IPC handlers for a MCP server
function registerIpcHandlers(
  name: string,
  client: Client | HttpClient,
  capabilities: Record<string, any> | undefined) {

  const feature: { [key: string]: any } = { name };

  const registerHandler = (method: string, schema: any) => {
    const eventName = `${name}-${method}`;
    console.log(`IPC Main ${eventName}`);
    try {
      ipcMain.removeHandler(eventName);
    } catch {}
    ipcMain.handle(eventName, async (event, params) => {
      return await manageRequests(client, `${method}`, schema, params);
    });
    return eventName;
  };

  const capabilitySchemas = {
    tools: {
      list: ListToolsResultSchema,
      call: CallToolResultSchema,
    },
    prompts: {
      list: ListPromptsResultSchema,
      get: GetPromptResultSchema,
    },
    resources: {
      list: ListResourcesResultSchema,
      read: ReadResourceResultSchema,
      'templates/list': ListResourceTemplatesResultSchema,
    },
  };

  // Register IPC handlers for all capability types regardless of capabilities
  // This ensures the feature object always has the methods, even if the server
  // reports empty capabilities initially
  for (const [type, actions] of Object.entries(capabilitySchemas)) {
    feature[type] = {};
    for (const [action, schema] of Object.entries(actions)) {
      feature[type][action] = registerHandler(`${type}/${action}`, schema);
    }
  }

  // Safely handle capabilities - ensure it's always an object
  const safeCapabilities = capabilities || {};
  console.log(`[DEBUG] registerIpcHandlers for ${name}: capabilities=${JSON.stringify(safeCapabilities)}, feature=${JSON.stringify(Object.keys(feature))}`);

  return feature;
}

async function bootstrapClientsFromConfig() {
  const config = readConfig(configPath);
  if (!config || !config.mcpServers || Object.keys(config.mcpServers).length === 0) {
    console.log('No MCP servers configured, skipping bootstrap');
    return;
  }

  const entries = Object.entries(config.mcpServers);
  console.log(`Bootstrapping ${entries.length} MCP servers...`);

  for (const [name, serverConfig] of entries) {
    console.log(`Initializing client for ${name}...`);
    try {
      const timeoutPromise = new Promise<Client | HttpClient>((resolve, reject) => {
        setTimeout(() => {
          reject(new Error(`Initialization of client for ${name} timed out after 30 seconds`));
        }, 30000);
      });

      const client = await Promise.race([
        initializeClient(name, serverConfig),
        timeoutPromise,
      ]);

      const capabilities = client.getServerCapabilities();
      const feature = registerIpcHandlers(name, client, capabilities);

      if (client instanceof HttpClient) {
        feature.type = 'http';
        feature.url = (client as HttpClient).getUrl();
      } else {
        feature.type = 'local';
        feature.command = serverConfig.command;
        feature.args = serverConfig.args;
      }
      feature.config = serverConfig;

      const existingIndex = features.findIndex(f => f.name === name);
      if (existingIndex !== -1) {
        features[existingIndex] = feature;
      } else {
        features.push(feature);
      }
      activeClients.set(name, client);

      console.log(`Server ${name} initialized and registered. Notifying renderer...`);
      BrowserWindow.getAllWindows().forEach(w => w.webContents.send('clients-updated'));
    } catch (error) {
      console.error(`Failed to initialize server ${name}:`, error?.message);
    }
  }

  console.log('All MCP servers bootstrap attempts completed. Features:', features.length);
}

// 初始化特定的服务器
async function bootstrapSpecificClients(serverNames: string[]) {
  const config = readConfig(configPath);
  if (!config || !config.mcpServers) {
    console.error('No config or mcpServers found');
    return;
  }

  // 过滤出需要初始化的服务器
  const serversToInit = serverNames.filter(name => config.mcpServers[name]);
  if (serversToInit.length === 0) {
    console.log('No valid servers to initialize');
    return;
  }

  console.log(`Initializing ${serversToInit.length} specific servers: ${serversToInit.join(', ')}`);

  try {
    // 为每个服务器初始化客户端
    for (const serverName of serversToInit) {
      const serverConfig = config.mcpServers[serverName];
      
      // 检查服务器是否已经存在
      const existingIndex = features.findIndex(f => f.name === serverName);
      if (existingIndex !== -1) {
        console.log(`Server ${serverName} already exists, removing old instance`);
        features.splice(existingIndex, 1);
      }

      try {
        const timeoutPromise = new Promise<Client | HttpClient>((resolve, reject) => {
          setTimeout(() => {
            reject(new Error(`Initialization of client for ${serverName} timed out after 30 seconds`));
          }, 30000);
        });

        const client = await Promise.race([
          initializeClient(serverName, serverConfig),
          timeoutPromise,
        ]);

        console.log(`${serverName} initialized specifically.`);
        const capabilities = client.getServerCapabilities();

        // 注册IPC处理程序
        const feature = registerIpcHandlers(serverName, client, capabilities);
        
        if (client instanceof HttpClient) {
          feature.type = 'http';
          feature.url = (client as HttpClient).getUrl();
        } else {
          feature.type = 'local';
          feature.command = serverConfig.command;
          feature.args = serverConfig.args;
        }

        // Set the full config for display in the management UI
        feature.config = serverConfig;

        features.push(feature);
        activeClients.set(serverName, client);
        console.log(`Server ${serverName} registered with IPC handlers`);
      } catch (error) {
        console.error(`Failed to initialize server ${serverName}:`, error?.message);
      }
    }

    console.log('Specific features updated:', features.length, features);
    BrowserWindow.getAllWindows().forEach(w => w.webContents.send('clients-updated'));
  } catch (error) {
    console.error('Error during specific client initialization:', error?.message);
  }
}

app.whenReady().then(async () => {

  // 启动内部npm仓库（仅用于动态安装/卸载外部 MCP，与内置 MCP 加载无关）
  console.log('正在启动内部npm仓库...');
  const registryInitialized = await npmRegistry.initialize(4873);
  if (registryInitialized) {
    console.log('✓ 内部npm仓库启动成功');
    notifier.notify({
      appID: 'CUIGUO',
      title: '插件管理已启动',
      message: '私有 npm 仓库运行在 http://localhost:4873'
    });
  } else {
    console.error('✗ 内部npm仓库启动失败');
    notifier.notify({
      appID: 'AIQL',
      title: '内部npm仓库启动失败',
      message: '私有 npm 仓库无法启动'
    });
  }

  // 初始化内置 MCP servers（offline self-contained，不依赖 npm registry）
  console.log('正在初始化内置 MCP servers...');
  const mcpInitSuccess = await initializeMcpServers(configPath);
  if (mcpInitSuccess) {
    console.log('✓ 内置 MCP servers 初始化成功');
    notifier.notify({
      appID: 'CUIGUO',
      title: 'MCP Servers 已就绪',
      message: '内置 MCP servers 已开箱即用'
    });
  } else {
    console.warn('⚠ 内置 MCP servers 初始化失败，将使用 config.json 中的配置');
  }

  createWindow();

  registerWindowControlHandlers();

  bootstrapClientsFromConfig().catch(err => {
    console.error('Deferred MCP client initialization failed:', err?.message);
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });

  ipcMain.handle('list-clients', () => {
    return features;
  });

  // Handle getting MCP configuration
  ipcMain.handle('get-mcp-config', () => {
    const config = readConfig(configPath);
    return config ? config.mcpServers : {};
  });

  ipcMain.handle('initialize-mcp-clients', async (event, serverNames?: string[]) => {
    // 如果提供了服务器名称列表，则只初始化这些服务器
    if (serverNames && serverNames.length > 0) {
      console.log(`Initializing specific MCP servers: ${serverNames.join(', ')}`);
      await bootstrapSpecificClients(serverNames);
    } else {
      // 否则初始化所有服务器（默认行为）
      await bootstrapClientsFromConfig();
    }
    return features;
  });

  // Handle dynamic MCP server initialization
  ipcMain.handle('initialize-mcp-server', async (event, serverName, serverConfig) => {
    try {
      console.log(`Dynamically initializing MCP server: ${serverName}`, serverConfig);

      // Check if server already exists
      const existingServerIndex = features.findIndex(f => f.name === serverName);
      if (existingServerIndex !== -1) {
        console.log(`Server ${serverName} already exists, skipping initialization`);
        return { success: false, message: 'Server already exists' };
      }

      // Initialize both local and HTTP servers using the unified initializeClient function
      try {
        const timeoutPromise = new Promise<Client | HttpClient>((resolve, reject) => {
          setTimeout(() => {
            reject(new Error(`Initialization of client for ${serverName} timed out after 30 seconds`));
          }, 30000);
        });

        const client = await Promise.race([
          initializeClient(serverName, serverConfig),
          timeoutPromise,
        ]);

        console.log(`${serverName} initialized dynamically.`);
        const capabilities = client.getServerCapabilities();
        console.log(`[DEBUG] Capabilities for ${serverName}:`, capabilities);

        // Register IPC handlers for the new server
        const newServerFeature = registerIpcHandlers(serverName, client, capabilities);
        console.log(`[DEBUG] Feature object for ${serverName}:`, newServerFeature);

        // Add config information to feature based on client type
        if (client instanceof HttpClient) {
          newServerFeature.type = 'http';
          newServerFeature.url = (client as HttpClient).getUrl();
        } else {
          newServerFeature.type = 'local';
          newServerFeature.command = serverConfig.command;
          newServerFeature.args = serverConfig.args;
        }

        newServerFeature.config = serverConfig;

        features.push(newServerFeature);
        activeClients.set(serverName, client);
        console.log(`[DEBUG] Features array now contains:`, features.map(f => ({ name: f.name, type: f.type, has_tools: !!f.tools })));

        console.log(`New server ${serverName} registered with IPC handlers`);
        BrowserWindow.getAllWindows().forEach(w => w.webContents.send('clients-updated'));

        // Save the server config (without the type field)
        const config = readConfig(configPath);
        if (config) {
          config.mcpServers[serverName] = cleanServerConfig(serverConfig);
          const saved = saveConfig(configPath, config);
          if (saved) {
            console.log(`Server ${serverName} configuration saved to config.json`);
          } else {
            console.warn(`Failed to save server ${serverName} configuration`);
          }
        }

        return {
          success: true,
          message: `Server ${serverName} initialized successfully`,
          feature: newServerFeature
        };
      } catch (error) {
        console.error(`Error initializing server ${serverName}:`, error?.message);
        return {
          success: false,
          message: `Failed to initialize server: ${error?.message}`
        };
      }
    } catch (error) {
      console.error(`Error initializing MCP server ${serverName}:`, error?.message);
      return {
        success: false,
        message: `Failed to initialize server: ${error?.message}`
      };
    }
  });

  // Handle MCP server deletion
  ipcMain.handle('delete-mcp-server', async (event, serverName) => {
    try {
      console.log(`Deleting MCP server: ${serverName}`);

      // Remove from features array
      const serverIndex = features.findIndex(f => f.name === serverName);
      if (serverIndex === -1) {
        console.log(`Server ${serverName} not found in features`);
        return { success: false, message: 'Server not found' };
      }

      features.splice(serverIndex, 1);

      // Close and remove the client
      const client = activeClients.get(serverName);
      if (client) {
        try {
          await (client as any).close?.();
        } catch (error) {
          console.warn(`Failed to close client ${serverName}:`, (error as Error)?.message);
        }
        activeClients.delete(serverName);
      }

      // Remove from config file
      const config = readConfig(configPath);
      if (config && config.mcpServers[serverName]) {
        delete config.mcpServers[serverName];
        const saved = saveConfig(configPath, config);
        if (saved) {
          console.log(`Server ${serverName} removed from config.json`);
        } else {
          console.warn(`Failed to remove server ${serverName} from config.json`);
        }
      }

      BrowserWindow.getAllWindows().forEach(w => w.webContents.send('clients-updated'));
      return {
        success: true,
        message: `Server ${serverName} deleted successfully`
      };
    } catch (error) {
      console.error(`Error deleting MCP server ${serverName}:`, error?.message);
      return {
        success: false,
        message: `Failed to delete server: ${error?.message}`
      };
    }
  });

  // 内部npm仓库管理 IPC 接口
  ipcMain.handle('registry-status', async () => {
    return await npmRegistry.getStatus();
  });

  ipcMain.handle('registry-start', async () => {
    const result = await npmRegistry.initialize();
    return {
      success: result,
      message: result ? '内部npm仓库启动成功' : '内部npm仓库启动失败',
      url: result ? 'http://localhost:4873' : null
    };
  });

  ipcMain.handle('registry-stop', async () => {
    const result = await npmRegistry.shutdown();
    return {
      success: result,
      message: !!result ? '内部npm仓库已停止' : '内部npm仓库停止失败'
    };
  });

  // 处理依赖包zip文件
  ipcMain.handle('registry-process-dependencies', async (event, fileData) => {
    try {
      // 创建进度回调函数
      const progressCallback = (percent: number, message: string) => {
        // 发送进度更新到渲染进程
        event.sender.send('registry-process-progress', { percent, message });
      };

      // 如果传入的是字符串，则认为是文件路径
      if (typeof fileData === 'string') {
        const result = await npmRegistry.processDependenciesZip(fileData, progressCallback);
        return {
          success: result,
          message: result ? '依赖包处理成功' : '依赖包处理失败'
        };
      }

      // 如果传入的是对象，则包含文件名和数据
      if (typeof fileData === 'object' && fileData.name && fileData.data) {
        // 创建临时文件
        const tempDir = os.tmpdir();
        const tempFilePath = path.join(tempDir, fileData.name);

        // 将数据写入临时文件
        const buffer = Buffer.from(fileData.data);
        writeFileSync(tempFilePath, buffer);

        // 处理依赖包
        const result = await npmRegistry.processDependenciesZip(tempFilePath, progressCallback);

        // 清理临时文件
        try {
          fs.unlinkSync(tempFilePath);
        } catch (err) {
          console.warn('清理临时文件失败:', err.message);
        }

        return {
          success: result,
          message: result ? '依赖包处理成功' : '依赖包处理失败'
        };
      }

      return {
        success: false,
        message: '无效的文件数据'
      };
    } catch (error) {
      return {
        success: false,
        message: `依赖包处理失败: ${error.message}`
      };
    }
  });

  // 配置npm使用内部仓库
  ipcMain.handle('registry-configure-npm', async () => {
    try {
      const result = await npmRegistry.configureNpm();
      return {
        success: result,
        message: result ? 'npm配置成功' : 'npm配置失败'
      };
    } catch (error) {
      return {
        success: false,
        message: `npm配置失败: ${error.message}`
      };
    }
  });

  // 文档转 Markdown：供渲染进程在 PDF/DOCX/PPTX/XLSX 附件场景下使用
  ipcMain.handle('document:convert-markdown', async (event, payload: { fileName: string; data: number[] | Uint8Array; mimeType?: string }) => {
    try {
      if (!payload || !payload.data) {
        return { success: false, markdown: null, title: null, error: 'No file data provided.', durationMs: 0, engine: 'markitdown-ts' };
      }
      return await convertDocumentToMarkdown(payload);
    } catch (error: any) {
      console.error('document:convert-markdown failed:', error);
      return {
        success: false,
        markdown: null,
        title: null,
        error: `IPC handler error: ${error?.message || error}`,
        durationMs: 0,
        engine: 'markitdown-ts'
      };
    }
  });



  // Skills management IPC handlers
  ipcMain.handle('skills:list-registry', () => {
    return skillEngine.listRegistrySkills();
  });
  ipcMain.handle('skills:install', async (event, name: string, currentInstalled: any[]) => {
    return skillEngine.installSkill(name, currentInstalled);
  });

  ipcMain.handle('skills:uninstall', async (event, name: string, currentInstalled: any[]) => {
    return skillEngine.uninstallSkill(name, currentInstalled);
  });

  ipcMain.handle('skills:toggle', async (event, name: string, enabled: boolean, currentInstalled: any[]) => {
    return skillEngine.toggleSkill(name, enabled, currentInstalled);
  });

  ipcMain.handle('skills:update-config', async (event, name: string, config: Record<string, any>, currentInstalled: any[]) => {
    return skillEngine.updateSkillConfig(name, config, currentInstalled);
  });

  ipcMain.handle('skills:match', async (event, userInput: string, currentInstalled: any[]) => {
    return skillEngine.matchSkill(userInput, currentInstalled);
  });

  ipcMain.handle('skills:get-manifest', async (event, name: string) => {
    return skillEngine.getSkillManifest(name);
  });

  ipcMain.handle('skills:get-system-prompt', async (event, name: string, currentInstalled: any[]) => {
    return skillEngine.getSkillSystemPrompt(name, currentInstalled);
  });

  ipcMain.handle('skills:record-usage', async (event, name: string, currentInstalled: any[]) => {
    const updated = skillEngine.recordSkillUsage(name, currentInstalled);
    return { success: true, installedSkills: updated };
  });

  ipcMain.handle('skills:import', async (event, manifestJson: string) => {
    return skillEngine.importSkill(manifestJson);
  });

  ipcMain.handle('skills:export', async (event, name: string) => {
    return skillEngine.exportSkill(name);
  });

  ipcMain.handle('skills:import-pack', async (event, filePath: string) => {
    return await skillEngine.importSkillPack(filePath);
  });

  ipcMain.handle('skills:import-pack-from-data', async (event, fileData: { name: string, data: number[] }) => {
    try {
      const tempDir = os.tmpdir();
      const tempFilePath = path.join(tempDir, fileData.name);
      const buffer = Buffer.from(fileData.data);
      writeFileSync(tempFilePath, buffer);

      const result = await skillEngine.importSkillPack(tempFilePath);

      try { fs.unlinkSync(tempFilePath); } catch {}

      return result;
    } catch (error: any) {
      return { success: false, message: `Failed to import skill pack: ${error.message}` };
    }
  });

  ipcMain.handle('skills:export-pack', async (event, skillNames: string[]) => {
    return await skillEngine.exportSkillPack(skillNames);
  });

  ipcMain.handle('skills:read-file-for-export', async (event, filePath: string) => {
    try {
      const data = readFileSync(filePath);
      try { fs.unlinkSync(filePath); } catch {}
      return Array.from(new Uint8Array(data));
    } catch (error: any) {
      return [];
    }
  });

  // Workflow management IPC handlers
  ipcMain.handle('skills:workflow-list', () => {
    return workflowStore.listWorkflows();
  });

  ipcMain.handle('skills:workflow-get', async (event, id: string) => {
    return workflowStore.getWorkflow(id);
  });

  ipcMain.handle('skills:workflow-create', async (event, name: string, steps: any[]) => {
    return workflowStore.createWorkflow(name, steps);
  });

  ipcMain.handle('skills:workflow-rename', async (event, id: string, name: string) => {
    return workflowStore.renameWorkflow(id, name);
  });

  ipcMain.handle('skills:workflow-save', async (event, id: string, steps: any[]) => {
    return workflowStore.saveWorkflow(id, steps);
  });

  ipcMain.handle('skills:workflow-delete', async (event, id: string) => {
    return workflowStore.deleteWorkflow(id);
  });

  ipcMain.handle('skills:workflow-count-skill-refs', async (event, skillName: string) => {
    return workflowStore.countWorkflowsReferencingSkill(skillName);
  });

  ipcMain.handle('skills:workflow-export', async (event, id: string) => {
    return workflowStore.exportWorkflow(id);
  });

  ipcMain.handle('skills:workflow-import', async (event, payload: { name: string; steps: any[] }) => {
    return workflowStore.importWorkflow(payload);
  });

  ipcMain.handle('skills:workflow-versions', async (event, workflowId: string) => {
    return workflowStore.listVersions(workflowId);
  });

  ipcMain.handle('skills:workflow-rollback', async (event, workflowId: string, versionId: number) => {
    return workflowStore.rollbackWorkflow(workflowId, versionId);
  });

  ipcMain.handle('skills:workflow-run', async (event, workflowId: string, currentInstalled: any[]) => {
    return await workflowRunner.runWorkflow(workflowId, currentInstalled);
  });

  ipcMain.handle('skills:workflow-check-cycle', async (event, rootWorkflowId: string, refWorkflowId: string) => {
    return workflowRunner.detectCycle(rootWorkflowId, refWorkflowId);
  });

  // Workspace management IPC handlers
  ipcMain.handle('workspace:list', () => {
    return workspaceStore.list();
  });

  ipcMain.handle('workspace:get-by-id', async (event, id: string) => {
    return workspaceStore.getById(id);
  });

  ipcMain.handle('workspace:create', async (event, name: string, p: string) => {
    return workspaceStore.create(name, p);
  });

  ipcMain.handle('workspace:rename', async (event, id: string, name: string) => {
    return workspaceStore.rename(id, name);
  });

  ipcMain.handle('workspace:set-active', async (event, id: string) => {
    return workspaceStore.setActive(id);
  });

  ipcMain.handle('workspace:get-active', async () => {
    return workspaceStore.getActive();
  });

  ipcMain.handle('workspace:mark-invalid', async (event, id: string) => {
    workspaceStore.markInvalid(id);
    return { success: true };
  });

  ipcMain.handle('workspace:update-path', async (event, id: string, newPath: string) => {
    return workspaceStore.updatePath(id, newPath);
  });

  ipcMain.handle('workspace:validate-path', async (event, p: string) => {
    return validateWorkspacePath(p);
  });

  ipcMain.handle('workspace:get-default-path', async () => {
    return getDefaultPath();
  });

  ipcMain.handle('workspace:choose-directory', async () => {
    const result = await dialog.showOpenDialog(mainWindowRef!, {
      properties: ['openDirectory']
    });
    return result.canceled ? null : result.filePaths[0];
  });

  ipcMain.handle('workspace:validate-on-startup', async () => {
    workspaceStore.validateAllOnStartup();
    return { success: true };
  });

  // File service IPC handlers
  ipcMain.handle('workspace:list-dir', async (event, dir: string) => {
    try {
      return { success: true, entries: fileService.listDir(dir) };
    } catch (err: any) {
      return { success: false, error: String(err) };
    }
  });

  ipcMain.handle('workspace:read-file', async (event, filePath: string) => {
    return fileService.readFile(filePath);
  });

  ipcMain.handle('workspace:read-file-binary', async (event, filePath: string) => {
    return fileService.readFileBinary(filePath);
  });

  ipcMain.handle('workspace:write-file', async (event, filePath: string, content: string) => {
    return fileService.writeFile(filePath, content);
  });

  // File operations IPC handlers (create/rename/delete/copy/move)
  ipcMain.handle('workspace:create-file', async (event, parentDir: string, name: string) => {
    if (typeof parentDir !== 'string' || typeof name !== 'string') {
      return { success: false, error: 'invalid args' };
    }
    const active = workspaceStore.getActive();
    if (!active) return { success: false, error: 'workspace missing' };
    return fileOpsService.createFile(active.path, parentDir, name);
  });

  ipcMain.handle('workspace:create-dir', async (event, parentDir: string, name: string) => {
    if (typeof parentDir !== 'string' || typeof name !== 'string') {
      return { success: false, error: 'invalid args' };
    }
    const active = workspaceStore.getActive();
    if (!active) return { success: false, error: 'workspace missing' };
    return fileOpsService.createDir(active.path, parentDir, name);
  });

  ipcMain.handle('workspace:rename-path', async (event, oldPath: string, newName: string) => {
    if (typeof oldPath !== 'string' || typeof newName !== 'string') {
      return { success: false, error: 'invalid args' };
    }
    const active = workspaceStore.getActive();
    if (!active) return { success: false, error: 'workspace missing' };
    return fileOpsService.rename(active.path, oldPath, newName);
  });

  ipcMain.handle('workspace:remove-path', async (event, targetPath: string) => {
    if (typeof targetPath !== 'string') {
      return { success: false, error: 'invalid args' };
    }
    const active = workspaceStore.getActive();
    if (!active) return { success: false, error: 'workspace missing' };
    return fileOpsService.remove(active.path, targetPath);
  });

  ipcMain.handle('workspace:copy-path', async (event, srcPath: string, destDir: string, conflict: string) => {
    if (typeof srcPath !== 'string' || typeof destDir !== 'string') {
      return { success: false, error: 'invalid args' };
    }
    const active = workspaceStore.getActive();
    if (!active) return { success: false, error: 'workspace missing' };
    return fileOpsService.copy(active.path, srcPath, destDir, conflict as any);
  });

  ipcMain.handle('workspace:move-path', async (event, srcPath: string, destDir: string, conflict: string) => {
    if (typeof srcPath !== 'string' || typeof destDir !== 'string') {
      return { success: false, error: 'invalid args' };
    }
    const active = workspaceStore.getActive();
    if (!active) return { success: false, error: 'workspace missing' };
    return fileOpsService.move(active.path, srcPath, destDir, conflict as any);
  });

  ipcMain.handle('workspace:copy-path-text', async (event, targetPath: string, absolute: boolean) => {
    if (typeof targetPath !== 'string') {
      return { success: false, error: 'invalid args' };
    }
    const active = workspaceStore.getActive();
    if (!active) return { success: false, error: 'workspace missing' };
    try {
      const text = absolute ? targetPath : path.relative(active.path, targetPath);
      clipboard.writeText(text);
      return { success: true };
    } catch (err: any) {
      return { success: false, error: String(err) };
    }
  });

  // Preview file (PDF/DOCX/PPTX/XLSX) by path → Markdown
  ipcMain.handle('workspace:preview-file', async (event, filePath: string) => {
    try {
      const resolved = path.resolve(filePath);
      const fileName = path.basename(resolved);
      const data = fs.readFileSync(resolved);
      const ext = path.extname(resolved).toLowerCase().replace('.', '');
      const supported = ['pdf', 'doc', 'docx', 'ppt', 'pptx', 'xls', 'xlsx', 'html', 'htm', 'csv'];
      if (!supported.includes(ext)) {
        return { success: false, markdown: null, error: `Unsupported preview type: .${ext}` };
      }
      const result = await convertDocumentToMarkdown({
        fileName,
        data: new Uint8Array(data),
      });
      return result;
    } catch (error: any) {
      return { success: false, markdown: null, error: String(error) };
    }
  });

  // Filesystem MCP rebuild IPC handler
  ipcMain.handle('workspace:rebuild-filesystem', async (event, rootPath: string) => {
    try {
      const { rebuildFilesystemServer } = await import('./mcp-manager.js');
      await rebuildFilesystemServer(rootPath);
      return { success: true };
    } catch (err: any) {
      return { success: false, error: String(err) };
    }
  });

  // Await drain (wait for in-flight LLM/MCP calls to complete)
  ipcMain.handle('workspace:await-drain', async () => {
    return { success: true };
  });

  ipcMain.handle('workspace:watch-start', (event, rootPath: string) => {
    return fileWatcherService.startWatching(rootPath, (uri: string, type: number) => {
      BrowserWindow.getAllWindows().forEach(w => w.webContents.send('workspace:file-changed', { uri, type }));
    });
  });

  ipcMain.handle('workspace:watch-stop', () => {
    return fileWatcherService.stopWatching();
  });

  ipcMain.handle('workspace:library-scan', async (_event, root: string) => {
    try {
      return await workspaceLibraryScanner.scan(root);
    } catch (e) {
      return { tsconfig: null, packageJson: null, files: [], skipped: 0, bytes: 0 };
    }
  });

  // Git service IPC handlers
  ipcMain.handle('workspace:git-check', async (event, dir: string) => {
    try {
      return await gitService.gitCheck(dir);
    } catch (err: any) {
      return { installed: false, hasRepo: false };
    }
  });

  ipcMain.handle('workspace:git-status', async (event, dir: string) => {
    try {
      const entries = await gitService.gitStatus(dir);
      return { success: true, entries };
    } catch (err: any) {
      return { success: false, error: String(err), entries: [] };
    }
  });

  ipcMain.handle('workspace:git-stage', async (event, dir: string, files: string[]) => {
    try {
      await gitService.gitStage(dir, files);
      return { success: true };
    } catch (err: any) {
      return { success: false, error: String(err) };
    }
  });

  ipcMain.handle('workspace:git-unstage', async (event, dir: string, files: string[]) => {
    try {
      await gitService.gitUnstage(dir, files);
      return { success: true };
    } catch (err: any) {
      return { success: false, error: String(err) };
    }
  });

  ipcMain.handle('workspace:git-commit', async (event, dir: string, message: string) => {
    try {
      const output = await gitService.gitCommit(dir, message);
      return { success: true, output };
    } catch (err: any) {
      return { success: false, error: String(err) };
    }
  });

  ipcMain.handle('workspace:git-diff', async (event, dir: string, file?: string, staged?: boolean) => {
    try {
      const result = await gitService.gitDiff(dir, file, staged);
      return { success: true, patch: result.patch, binary: result.binary };
    } catch (err: any) {
      return { success: false, error: String(err), patch: '', binary: false };
    }
  });

  ipcMain.handle('workspace:git-log', async (event, dir: string, opts?: { skip?: number; limit?: number }) => {
    try {
      const entries = await gitService.gitLog(dir, opts);
      return { success: true, entries };
    } catch (err: any) {
      return { success: false, error: String(err), entries: [] };
    }
  });

  ipcMain.handle('workspace:git-show', async (event, dir: string, hash: string) => {
    try {
      const result = await gitService.gitShow(dir, hash);
      return { success: true, files: result.files, patch: result.patch };
    } catch (err: any) {
      return { success: false, error: String(err), files: [], patch: '' };
    }
  });

  ipcMain.handle('workspace:git-pull', async (event, dir: string) => {
    try {
      return await gitService.gitPull(dir);
    } catch (err: any) {
      return { success: false, output: String(err), conflicted: false };
    }
  });

  ipcMain.handle('workspace:git-push', async (event, dir: string) => {
    try {
      return await gitService.gitPush(dir);
    } catch (err: any) {
      return { success: false, output: String(err), rejected: false, noUpstream: false };
    }
  });

  // MCP Server management IPC handlers
  ipcMain.handle('mcp:list-installed', async () => {
    const { listInstalledMcpServers } = await import('./mcp-manager.js');
    return listInstalledMcpServers();
  });

  ipcMain.handle('mcp:install', async (event, packageName: string) => {
    const { installMcpServer } = await import('./mcp-manager.js');
    const success = await installMcpServer(packageName);
    return { success, message: success ? `Installed ${packageName}` : `Failed to install ${packageName}` };
  });

  ipcMain.handle('mcp:uninstall', async (event, packageName: string) => {
    const { uninstallMcpServer } = await import('./mcp-manager.js');
    const success = await uninstallMcpServer(packageName);
    return { success, message: success ? `Uninstalled ${packageName}` : `Failed to uninstall ${packageName}` };
  });

  ipcMain.handle('mcp:get-servers-dir', () => {
    return getMcpServersDir();
  });

  ipcMain.handle('mcp:get-builtin-servers', () => {
    return BUILTIN_SERVERS;
  });

  // Self-Evolution IPC handlers
  ipcMain.handle('memory:read', () => {
    return memoryStore.getMemoryForPrompt();
  });

  ipcMain.handle('memory:write', (_event, params: { action: string; target: string; content?: string; old_text?: string }) => {
    return memoryStore.handleMemoryToolCall(params);
  });

  ipcMain.handle('memory:search', (_event, query: string, limit?: number) => {
    return memoryStore.searchMemory(query, limit);
  });

  ipcMain.handle('memory:list', (_event, target?: string) => {
    return memoryStore.listMemory(target);
  });

  ipcMain.handle('session:save', (_event, sessionId: string, messages: any[], model?: string, provider?: string) => {
    memoryStore.saveSession(sessionId, messages, model, provider);
    return { success: true };
  });

  ipcMain.handle('session:search', (_event, query: string, limit?: number) => {
    return memoryStore.handleSessionSearchToolCall({ query, limit });
  });

  ipcMain.handle('session:list', (_event, limit?: number) => {
    return memoryStore.listSessions(limit);
  });

  ipcMain.handle('skill:create', (_event, manifest: memoryStore.AgentSkillManifest) => {
    return memoryStore.handleSkillManageToolCall({ action: 'create', manifest });
  });

  ipcMain.handle('skill:patch', (_event, name: string, patches: Partial<memoryStore.AgentSkillManifest>) => {
    return memoryStore.handleSkillManageToolCall({ action: 'patch', name, patches });
  });

  ipcMain.handle('skill:delete', (_event, name: string) => {
    return memoryStore.handleSkillManageToolCall({ action: 'delete', name });
  });

  ipcMain.handle('skill:list-agent', () => {
    return memoryStore.handleSkillManageToolCall({ action: 'list' });
  });

  ipcMain.handle('pending:add', (_event, type: string, action: string, payload: any, source?: string) => {
    const id = memoryStore.addPendingWrite(type, action, payload, source);
    return { success: true, id };
  });

  ipcMain.handle('pending:list', (_event, status?: string) => {
    return memoryStore.listPendingWrites(status);
  });

  ipcMain.handle('pending:approve', (_event, id: number) => {
    return memoryStore.approvePendingWrite(id);
  });

  ipcMain.handle('pending:reject', (_event, id: number) => {
    return memoryStore.rejectPendingWrite(id);
  });

  // Panel layout config persistence
  const panelConfigDir = path.join(os.homedir(), '.chat-mcp', 'config');
  const panelConfigFile = path.join(panelConfigDir, 'panel-layout.json');

  ipcMain.handle('panel-config:load', () => {
    try {
      if (fs.existsSync(panelConfigFile)) {
        const data = fs.readFileSync(panelConfigFile, 'utf-8');
        return JSON.parse(data);
      }
      return null;
    } catch (e) {
      console.error('Failed to load panel config:', e);
      return null;
    }
  });

  ipcMain.handle('panel-config:save', (_event, config: any) => {
    try {
      fs.mkdirSync(panelConfigDir, { recursive: true });
      fs.writeFileSync(panelConfigFile, JSON.stringify(config, null, 2), 'utf-8');
      return { success: true };
    } catch (e) {
      console.error('Failed to save panel config:', e);
      return { success: false, error: String(e) };
    }
  });

  // Features are already initialized above, no need to re-register handlers
  console.log('Final features:', features);

  // LSP IPC Handlers
  lspProcessManager.onStatusChanged((language: string, status: string) => {
    BrowserWindow.getAllWindows().forEach(w => w.webContents.send('lsp:status-changed', { language, status }));
  });

  lspProcessManager.onDiagnostics((language: string, uri: string, diagnostics: any[]) => {
    BrowserWindow.getAllWindows().forEach(w => w.webContents.send('lsp:diagnostics', { language, uri, diagnostics }));
  });

  ipcMain.handle('lsp:start', async (_event, language: string, command: string, args: string[], rootUri: string) => {
    return lspProcessManager.startLanguageServer(language, command, args, rootUri);
  });

  ipcMain.handle('lsp:stop', async (_event, language: string) => {
    return lspProcessManager.stopLanguageServer(language);
  });

  ipcMain.handle('lsp:request', async (_event, language: string, method: string, params: any, timeoutMs?: number) => {
    return lspProcessManager.sendRequest(language, method, params, timeoutMs || 5000);
  });

  ipcMain.handle('lsp:notify', (_event, language: string, method: string, params: any) => {
    lspProcessManager.sendNotification(language, method, params);
    return { success: true };
  });

  ipcMain.handle('lsp:status', (_event, language: string) => {
    return lspProcessManager.getStatus(language);
  });

  ipcMain.handle('lsp:cancelRequest', (_event, language: string, requestId: number) => {
    lspProcessManager.cancelRequest(language, requestId);
    return { success: true };
  });

  ipcMain.handle('lsp:capabilities', (_event, language: string) => {
    return lspProcessManager.getCapabilities(language);
  });

  ipcMain.handle('lsp:detect', async () => {
    try {
      return await detectLspServers();
    } catch (e) {
      return {};
    }
  });

  ipcMain.handle('lsp-config:save', (_event, config: any) => {
    return lspConfigPersistence.save(config);
  });

  ipcMain.handle('lsp-config:load', () => {
    return lspConfigPersistence.load();
  });

  ipcMain.handle('lsp-plugin:install', async (_event, packageName: string) => {
    return lspPluginPackManager.install(packageName);
  });

  ipcMain.handle('lsp-plugin:uninstall', async (_event, language: string) => {
    return lspPluginPackManager.uninstall(language);
  });

  ipcMain.handle('lsp-plugin:import', async (_event, fileData: any) => {
    return lspPluginPackManager.importConfig(fileData);
  });

  ipcMain.handle('lsp-plugin:export', async (_event, language: string) => {
    return lspPluginPackManager.exportConfig(language);
  });

});

// Gracefully close all active MCP clients to avoid EPIPE errors in child processes
async function closeAllClients(): Promise<void> {
  if (activeClients.size === 0) return;
  console.log(`正在关闭 ${activeClients.size} 个 MCP 客户端...`);
  const closePromises: Promise<void>[] = [];
  for (const [name, client] of activeClients) {
    closePromises.push(
      Promise.race([
        (async () => {
          try {
            await (client as any).close?.();
            console.log(`✓ 客户端 ${name} 已关闭`);
          } catch (error) {
            console.warn(`关闭客户端 ${name} 失败:`, (error as Error)?.message);
          }
        })(),
        new Promise<void>((resolve) => setTimeout(resolve, 3000)),
      ])
    );
  }
  await Promise.all(closePromises);
  activeClients.clear();
}

app.on('window-all-closed', async () => {
  // 先优雅关闭 MCP 客户端
  await closeAllClients();

  // 停止内部npm仓库
  console.log('正在停止内部npm仓库...');
  await npmRegistry.shutdown();
  console.log('✓ 内部npm仓库已停止');

  if (process.platform !== 'darwin') app.quit();
});

// 确保在应用退出前停止内部npm仓库
app.on('before-quit', async () => {
  // 先优雅关闭 MCP 客户端
  await closeAllClients();

  // 停止内部npm仓库
  console.log('应用即将退出，正在停止内部npm仓库...');
  await npmRegistry.shutdown();
  console.log('✓ 内部npm仓库已停止');

  // 关闭自进化数据库
  memoryStore.closeDb();
  console.log('✓ 自进化数据库已关闭');

  // 关闭工作流数据库
  workflowStore.closeWorkflowDb();
  console.log('✓ 工作流数据库已关闭');

  // 停止所有 LSP 服务器
  lspProcessManager.stopAllServers();
  console.log('✓ LSP 服务器已停止');
});