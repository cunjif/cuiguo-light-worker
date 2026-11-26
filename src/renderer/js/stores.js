/**
 * ==========================================================================
 * Pinia 状态管理 Store 定义
 * ==========================================================================
 * 包含所有应用状态管理：MCP、Agent、Setting、Resource、Skill、
 * Snackbar、Message、History、DefaultChoice、Chatbot、Language
 */

// 从全局库 (UMD/IIFE) 解构常用 API，供本文件及后续脚本（components.js / i18n.js / app.js）使用
// 由于 classic <script> 顶层的 const/let 共享全局词法环境，这里集中声明一次即可
const { ref, reactive, computed, watch, nextTick, onMounted, onUnmounted, onUpdated, defineComponent, createApp } = Vue;
const { defineStore, createPinia, storeToRefs } = Pinia;
const { createI18n, useI18n } = VueI18n;
const { createVuetify } = Vuetify;

// ==========================================================================
// MCP Store - MCP 服务器和工具管理
// ==========================================================================

/**
 * MCP Store
 * 管理 MCP 服务器的连接、工具列表获取、工具调用
 */
const useMcpStore = defineStore("mcpStore", {
    state: () => ({
        /** @type {Array} MCP 工具列表 */
        serverTools: [],
        /** @type {boolean} 是否正在加载工具 */
        loading: true,
        /** @type {Object} MCP 服务器映射 */
        mcpServers: {},
    }),

    getters: {
        /**
         * 获取当前所有 MCP 服务器
         * @returns {Object}
         */
        getServers: (state) => {
            console.log('MCP:', Object.keys(state.mcpServers))
            return state.mcpServers;
        },
    },

    actions: {
        /**
         * 更新 MCP 服务器列表
         */
        updateServers: async function () {
            try {
                this.mcpServers = await window.getServers();
                console.log('Updated MCP servers:', Object.keys(this.mcpServers));
            } catch (error) {
                console.error('Failed to update MCP servers:', error);
                this.mcpServers = {};
            }
        },

        /**
         * 列出所有 MCP 服务器的资源
         * @returns {Array} 资源列表
         */
        listServerResources: async function () {
            await this.updateServers();
            const mcpServers = this.getServers
            const mcpKeys = Object.keys(mcpServers)
            const mcpResources = []
            for (const key of mcpKeys) {
                const resources = mcpServers[key]?.resources
                if (resources) {
                    mcpResources.push({
                        name: key,
                        list: resources.list,
                        templatesList: resources['templates/list']
                    })
                }
            }
            return mcpResources
        },

        /**
         * 加载所有 MCP 服务器的工具列表
         */
        loadTools: function () {
            this.loading = true
            try {
                this.listTools().then((tools) => {
                    this.serverTools = tools.map(tool => {
                        return {
                            name: tool.function.name,
                            description: tool.function.description
                        }
                    })
                    return
                })
            } catch (error) {
                console.error('Failed to load tools:', error);
            } finally {
                this.loading = false;
            }
        },

        /**
         * 列出所有 MCP 服务器的工具
         * @returns {Array|null} 工具列表
         */
        listTools: async function () {
            await this.updateServers();
            const mcpServers = this.getServers
            console.log(`List MCP Servers: ${Object.keys(mcpServers)}`)
            if (!mcpServers) {
                console.warn('No MCP servers available');
                return null
            }
            const mcpKeys = Object.keys(mcpServers)
            console.log(`[listTools] Found ${mcpKeys.length} servers: ${mcpKeys.join(', ')}`);

            const mcpTools = []
            for (const key of mcpKeys) {
                const server = mcpServers[key];
                const toolsListFunction = server?.tools?.list;

                console.log(`[listTools] Processing server "${key}":`, {
                    has_tools: !!server?.tools,
                    is_function: typeof toolsListFunction === 'function',
                    toolsListFunction: toolsListFunction?.toString?.()?.substring(0, 100)
                });

                if (typeof toolsListFunction === 'function') {
                    try {
                        const tools = await toolsListFunction();
                        console.log(`[listTools] Server "${key}" returned tools:`, tools);

                        if (tools && Array.isArray(tools.tools)) {
                            console.log(`[listTools] Server "${key}" has ${tools.tools.length} tools`);
                            for (const tool of tools.tools) {
                                mcpTools.push({
                                    type: 'function',
                                    function: {
                                        name: tool.name,
                                        description: tool.description,
                                        parameters: tool.inputSchema,
                                    }
                                });
                            }
                        } else {
                            console.warn(`[listTools] Server "${key}" returned invalid tools format:`, tools);
                        }
                    } catch (error) {
                        console.error(`[listTools] Error calling tools.list() on server "${key}":`, error);
                    }
                } else {
                    console.warn(`[listTools] Server "${key}" tools.list is not a function. Type: ${typeof toolsListFunction}, Value: ${toolsListFunction}`);
                }
            }

            console.log(`[listTools] Total tools collected: ${mcpTools.length}`, mcpTools);

            const selfEvolutionTools = [
                {
                    type: 'function',
                    function: {
                        name: 'memory',
                        description: '管理你的持久记忆。memory=环境事实/经验教训(2200字符限制)，user=用户偏好/画像(1375字符限制)。记忆在下次会话生效。超限时需先合并/删除旧条目。',
                        parameters: {
                            type: 'object',
                            properties: {
                                action: { type: 'string', enum: ['add', 'replace', 'remove', 'list'], description: '操作类型' },
                                target: { type: 'string', enum: ['memory', 'user'], description: 'memory=环境事实/经验, user=用户偏好/画像' },
                                content: { type: 'string', description: 'add/replace 时的内容' },
                                old_text: { type: 'string', description: 'replace/remove 时的匹配子串' }
                            },
                            required: ['action', 'target']
                        }
                    }
                },
                {
                    type: 'function',
                    function: {
                        name: 'session_search',
                        description: '搜索历史对话。用于回忆过去讨论的内容、查找之前的解决方案。',
                        parameters: {
                            type: 'object',
                            properties: {
                                query: { type: 'string', description: '搜索关键词' },
                                limit: { type: 'integer', description: '返回结果数量，默认5', default: 5 }
                            },
                            required: ['query']
                        }
                    }
                },
                {
                    type: 'function',
                    function: {
                        name: 'skill_manage',
                        description: '管理你的技能库。创建新技能以保存可复用的工作流程和专业知识，技能可通过关键词在后续对话中自动激活。创建技能后，你将在类似场景下自动获得该技能的提示词注入。',
                        parameters: {
                            type: 'object',
                            properties: {
                                action: { type: 'string', enum: ['create', 'patch', 'delete', 'list'], description: '操作类型' },
                                name: { type: 'string', description: '技能名称（create/patch/delete时必填，仅允许字母数字下划线连字符）' },
                                manifest: {
                                    type: 'object',
                                    description: 'create 时的技能清单',
                                    properties: {
                                        name: { type: 'string', description: '技能名称' },
                                        version: { type: 'string', description: '版本号，默认1.0.0' },
                                        displayName: { type: 'object', properties: { zh: { type: 'string' }, en: { type: 'string' } } },
                                        description: { type: 'object', properties: { zh: { type: 'string' }, en: { type: 'string' } } },
                                        icon: { type: 'string', description: '图标，默认mdi-robot' },
                                        category: { type: 'string', description: '分类，默认custom' },
                                        tags: { type: 'array', items: { type: 'string' } },
                                        triggers: { type: 'array', items: { type: 'object', properties: { type: { type: 'string' }, value: { type: 'string' }, priority: { type: 'number' } } } },
                                        systemPrompt: { type: 'string', description: '技能的系统提示词（必填）' },
                                        userPromptTemplate: { type: 'string' }
                                    },
                                    required: ['name', 'systemPrompt']
                                },
                                patches: {
                                    type: 'object',
                                    description: 'patch 时的更新字段',
                                    properties: {
                                        systemPrompt: { type: 'string' },
                                        triggers: { type: 'array', items: { type: 'object' } },
                                        tags: { type: 'array', items: { type: 'string' } },
                                        description: { type: 'object' }
                                    }
                                }
                            },
                            required: ['action']
                        }
                    }
                }
            ];

            return [...selfEvolutionTools, ...mcpTools]
        },

        /**
         * 根据名称获取工具
         * @param {string} tool_name - 工具名称
         * @returns {Object} 包含 server 和 tool 信息的对象
         */
        getTool: async function (tool_name) {
            await this.updateServers();
            const mcpServers = this.getServers;
            console.log(`Get MCP Servers: ${Object.keys(mcpServers)}`)
            const mcpKeys = Object.keys(mcpServers);
            const result = await Promise.any(mcpKeys.map(async (key) => {
                const toolsListFunction = mcpServers[key]?.tools?.list;
                if (typeof toolsListFunction === 'function') {
                    const tools = await toolsListFunction();
                    if (tools && Array.isArray(tools.tools)) {
                        const foundTool = tools.tools.find(tool => tool.name === tool_name);
                        if (foundTool) {
                            return { server: key, tool: foundTool };
                        }
                    }
                }
                throw new Error(`Tool ${tool_name} not found on server ${key}`);
            }));
            return result;
        },

        /**
         * 调用 MCP 工具
         * @param {string} tool_name - 工具名称
         * @param {string} tool_args - JSON 格式的工具参数
         * @returns {Object} 工具调用结果
         */
        callTool: async function (tool_name, tool_args) {
            const builtinResult = await this.callBuiltinTool(tool_name, tool_args);
            if (builtinResult !== null) {
                return builtinResult;
            }

            await this.updateServers();
            const tool = await this.getTool(tool_name)
            if (!tool) {
                return this.packReturn(`Tool name '${tool_name}' not found`)
            }

            let tool_arguments
            try {
                tool_arguments = JSON.parse(tool_args)
            } catch (e) {
                return this.packReturn(`Arguments JSON parse error: '${e}'`)
            }

            const params = {
                name: tool_name,
                arguments: tool_arguments
            }

            const result = await this.getServers[tool.server].tools.call(params)
            return result
        },

        callBuiltinTool: async function (tool_name, tool_args) {
            const selfEvolutionAPI = window.selfEvolutionAPI;
            if (!selfEvolutionAPI) return null;

            let tool_arguments;
            try {
                tool_arguments = JSON.parse(tool_args);
            } catch (e) {
                return null;
            }

            if (tool_name === 'memory') {
                try {
                    const result = await selfEvolutionAPI.memoryWrite({
                        action: tool_arguments.action,
                        target: tool_arguments.target || 'memory',
                        content: tool_arguments.content,
                        old_text: tool_arguments.old_text
                    });
                    const text = result.success
                        ? `Memory ${result.error === 'no duplicate added' ? 'no duplicate added' : 'updated'}. Usage: ${result.usage || 'ok'}${result.error && result.error !== 'no duplicate added' ? '' : ''}`
                        : `Error: ${result.error}`;

                    if (result.success && result.error !== 'no duplicate added') {
                        const agentStore = useAgentStore();
                        agentStore.loadMemoryForPrompt();
                        useSnackbarStore().showInfoMessage(`Memory updated (${tool_arguments.action}) [${result.usage || 'ok'}]`);
                    }

                    return this.packReturn(text);
                } catch (e) {
                    return this.packReturn(`Memory tool error: ${e.message}`);
                }
            }

            if (tool_name === 'session_search') {
                try {
                    const result = await selfEvolutionAPI.sessionSearch(
                        tool_arguments.query,
                        tool_arguments.limit || 5
                    );
                    if (result.results && result.results.length > 0) {
                        const text = result.results.map(r =>
                            `[Session: ${r.session_id}] [${r.role}] ${r.content.substring(0, 200)}`
                        ).join('\n---\n');
                        return this.packReturn(text);
                    }
                    return this.packReturn('No matching sessions found.');
                } catch (e) {
                    return this.packReturn(`Session search error: ${e.message}`);
                }
            }

            if (tool_name === 'skill_manage') {
                try {
                    let result;
                    if (tool_arguments.action === 'create') {
                        result = await selfEvolutionAPI.skillCreate(tool_arguments.manifest);
                    } else if (tool_arguments.action === 'patch') {
                        result = await selfEvolutionAPI.skillPatch(tool_arguments.name, tool_arguments.patches);
                    } else if (tool_arguments.action === 'delete') {
                        result = await selfEvolutionAPI.skillDelete(tool_arguments.name);
                    } else if (tool_arguments.action === 'list') {
                        result = await selfEvolutionAPI.skillListAgent();
                    } else {
                        return this.packReturn(`Unknown skill_manage action: ${tool_arguments.action}`);
                    }

                    if (tool_arguments.action === 'list') {
                        const skills = result.skills || [];
                        if (skills.length === 0) {
                            return this.packReturn('No agent-created skills yet.');
                        }
                        const text = skills.map(s =>
                            `[${s.name}] v${s.version} — ${s.description?.zh || s.description?.en || ''} | Triggers: ${s.triggers?.map(t => t.value).join(', ') || 'none'}`
                        ).join('\n');
                        return this.packReturn(text);
                    }

                    const text = result.success
                        ? `Skill ${tool_arguments.action}d successfully.${result.name ? ` Name: ${result.name}` : ''}`
                        : `Error: ${result.error}`;

                    if (result.success && tool_arguments.action === 'create') {
                        useSnackbarStore().showInfoMessage(`Skill "${result.name}" created by agent`);
                    }

                    return this.packReturn(text);
                } catch (e) {
                    return this.packReturn(`Skill manage error: ${e.message}`);
                }
            }

            return null;
        },

        /**
         * 转换 MCP 返回内容项
         * @param {Object} item - 内容项
         * @returns {Object} 转换后的内容项
         */
        convertItem: function (item) {
            if (item.type === "text") {
                return item;
            } else if (item.type === "image") {
                const imageUrl = `data:${item.mimeType};base64,${item.data}`;
                return {
                    type: 'image_url',
                    image_url: { url: imageUrl }
                };
            }
        },

        /**
         * 打包返回文本消息
         * @param {string} string - 消息文本
         * @returns {Object} 标准化的返回格式
         */
        packReturn: (string) => {
            return {
                content: [{
                    type: 'text',
                    text: string
                }]
            }
        },

        /**
         * 添加 MCP 服务器
         * @param {Object} settingStore - Setting Store 实例
         */
        addMcpServer: function (settingStore) {
            if (!settingStore.mcpServerName) {
                console.error('Server name is required');
                alert('Server name is required');
                return;
            }

            try {
                let config = {};
                if (settingStore.mcpServerConfig) {
                    config = JSON.parse(settingStore.mcpServerConfig);
                }

                let serverConfig = {
                    type: settingStore.mcpServerType,
                    ...config
                };

                if (settingStore.mcpServerType === 'http') {
                    if (!settingStore.mcpServerUrl) {
                        console.error('Server URL is required for HTTP/SSE servers');
                        alert('Server URL is required for HTTP/SSE servers');
                        return;
                    }
                    serverConfig = {
                        type: 'http',
                        url: settingStore.mcpServerUrl,
                        port: settingStore.mcpServerPort ? parseInt(settingStore.mcpServerPort) : undefined,
                        transport: 'sse',
                        ...config
                    };
                } else if (settingStore.mcpServerType === 'local') {
                    if (!settingStore.mcpServerCommand) {
                        console.error('Command is required for local servers');
                        alert('Command is required for local servers');
                        return;
                    }
                    const args = settingStore.mcpServerArgs
                        ? settingStore.mcpServerArgs.split('\n').filter(arg => arg.trim())
                        : [];
                    serverConfig = {
                        type: 'local',
                        command: settingStore.mcpServerCommand,
                        args: args.length > 0 ? args : undefined,
                        ...config
                    };
                }

                const dynamicServers = JSON.parse(sessionStorage.getItem('dynamicMcpServers') || '{}');
                dynamicServers[settingStore.mcpServerName] = serverConfig;
                sessionStorage.setItem('dynamicMcpServers', JSON.stringify(dynamicServers));

                console.log('MCP Server configuration added:', settingStore.mcpServerName, serverConfig);
                console.log('Stored in sessionStorage. Current dynamic servers:', Object.keys(dynamicServers));
                console.log(`Successfully added ${settingStore.mcpServerType} MCP server: ${settingStore.mcpServerName}`);
            } catch (error) {
                console.error('Failed to add MCP server:', error);
                alert('Failed to add MCP server: ' + error.message);
            }
        },

        /**
         * 获取服务器列表
         * @returns {Array} 服务器列表
         */
        getServersList: async function () {
            try {
                const clients = await window.listClients();
                console.log('getServersList called, clients from main:', clients);

                const serverList = [];
                if (Array.isArray(clients)) {
                    for (const client of clients) {
                        // Prefer the full config from the main process if available
                        const config = client.config || {
                            type: client.type || 'local',
                            url: client.url || undefined,
                            command: client.command || undefined,
                            args: client.args || undefined,
                            message: client.message || undefined
                        };
                        // Ensure type is always set for display purposes
                        if (!config.type) {
                            config.type = client.type || (config.url ? 'http' : 'local');
                        }
                        serverList.push({
                            name: client.name,
                            config: config,
                            status: 'unknown'
                        });
                    }
                } else if (typeof clients === 'object' && clients !== null) {
                    for (const [name, serverConfig] of Object.entries(clients)) {
                        serverList.push({
                            name: name,
                            config: serverConfig,
                            status: 'unknown'
                        });
                    }
                }

                const dedupMap = new Map();
                for (const item of serverList) {
                    dedupMap.set(item.name, item);
                }
                const dedupedList = [...dedupMap.values()];

                console.log('Returning server list:', dedupedList);
                return dedupedList;
            } catch (error) {
                console.error('Error fetching server list:', error);
                return [];
            }
        },

        /**
         * 测试 MCP 服务器连接
         * @param {string} serverName - 服务器名称
         * @returns {Object} 测试结果 {available, message}
         */
        testServer: async function (serverName) {
            const mcpServers = this.getServers;
            if (!mcpServers || !mcpServers[serverName]) {
                console.error(`Server ${serverName} not found`);
                return { available: false, message: 'Server not found' };
            }

            const serverConfig = mcpServers[serverName];
            console.log(mcpServers);
            console.log(serverName);
            try {
                const toolsListFunction = serverConfig.tools?.list;
                if (typeof toolsListFunction === 'function') {
                    try {
                        const tools = await toolsListFunction();
                        if (tools && Array.isArray(tools.tools)) {
                            return { available: true, message: `Local server available with ${tools.tools.length} tools` };
                        }
                    } catch (err) {
                        console.log(`Local server test failed: ${err.message}`);
                    }
                }

                const url = serverConfig.url;
                console.log(serverConfig)
                if (url) {
                    try {
                        const response = await fetch(url, {
                            method: 'HEAD',
                            timeout: 5000
                        });
                        console.log(response);
                        if (response.ok || response.status === 404) {
                            return { available: true, message: 'HTTP server is reachable' };
                        } else {
                            return { available: false, message: `HTTP server returned status ${response.status}` };
                        }
                    } catch (err) {
                        console.log(`HTTP server test failed: ${err.message}`);
                    }
                }

                return { available: false, message: 'Server is not available (both local and HTTP tests failed)' };
            } catch (error) {
                console.error(`Error testing server ${serverName}:`, error);
                return { available: false, message: `Error: ${error.message}` };
            }
        },

        /**
         * 删除 MCP 服务器
         * @param {string} serverName - 服务器名称
         * @returns {boolean} 是否删除成功
         */
        deleteServer: function (serverName) {
            const mcpServers = this.getServers;
            if (mcpServers && mcpServers[serverName]) {
                delete mcpServers[serverName];
                console.log(`Server ${serverName} deleted`);
                this.loadTools();
                return true;
            }
            return false;
        }
    },
});

// ==========================================================================
// Agent Store - Agent 看板管理
// ==========================================================================

/**
 * Agent Store
 * 管理 Agent 看板的列和卡片，支持拖拽排序
 */
const useAgentStore = defineStore("agentStore", {
    state: () => ({
        /** @type {Object|null} 当前编辑的卡片 */
        card: null,
        /** @type {Array} 看板列 */
        columns: [],
        /** @type {boolean} 编辑对话框是否显示 */
        editDialog: false,
    }),

    persist: {
        enabled: true,
        strategies: [{ storage: sessionStorage }],
    },

    getters: {
        /**
         * 获取拖拽配置选项
         * @returns {Object} vuedraggable 配置
         */
        getDragOption: () => {
            return {
                animation: 200,
                group: "task",
                disabled: false,
                ghostClass: "ghost",
            };
        },
    },

    actions: {
        /**
         * 向指定列添加新卡片
         * @param {Object} column - 目标列
         */
        addCard(column) {
            const { addTitle, key } = column;
            if (!addTitle) return;
            let newCard = {
                id: "_" + Math.random().toString(36).substring(2, 11),
                state: key,
                title: addTitle,
                description: "",
                refFile: null,
                refText: "",
                order: -1,
            };
            column.cards.unshift(newCard);
            column.addTitle = "";
            column.isAddVisible = false;
        },

        /**
         * 删除指定列的卡片
         * @param {Object} column - 列对象
         * @param {number} index - 卡片索引
         */
        deleteCard(column, index) {
            column.cards.splice(index, 1);
        },

        /**
         * 编辑卡片
         * @param {Object} card - 卡片对象
         */
        editCard(card) {
            this.card = { ...card }
            this.editDialog = true;
        },

        /**
         * 保存卡片编辑
         */
        saveCard() {
            const editCard = this.card
            if (editCard) {
                let foundCard = this.columns
                    .flatMap(column => column.cards)
                    .find(card => card.id === this.card.id);
                if (foundCard) {
                    foundCard.title = editCard.title;
                    foundCard.refText = editCard.refText
                    foundCard.refFile = editCard.refFile
                    foundCard.description = editCard.description;
                    this.editDialog = false;
                }
            }
        },

        /**
         * 构建 Prompt 消息 - 将 Agent 卡片和 Skill 提示词组合为系统消息
         * @param {Array} conversation - 当前对话
         * @returns {Array} 包含系统提示词的对话数组
         */
        promptMessage(conversation) {
            const result = this.columns[0].cards
                .filter((item) => {
                    return item.description !== "" || item.refText !== "";
                })
                .map(item => (
                    item.refText ? `${item.description}\n###\n${item.refText}\n###` : item.description
                ))
                .join('\n\n');

            const systemParts = [];
            if (result) {
                systemParts.push(result);
            }
            const _skillStore = useSkillStore();
            if (_skillStore.activeSkillPrompt) {
                systemParts.push(_skillStore.activeSkillPrompt);
            }

            const memoryParts = this.getMemoryPromptParts();
            if (memoryParts) {
                systemParts.push(memoryParts);
            }

            if (systemParts.length > 0) {
                return [{ content: systemParts.join('\n\n---\n\n'), role: "system" }, ...conversation]
            } else {
                return [...conversation]
            }
        },

        getMemoryPromptParts() {
            const memoryData = this._cachedMemoryPrompt;
            if (!memoryData) return null;
            const parts = [];
            if (memoryData.memoryText) parts.push(memoryData.memoryText);
            if (memoryData.userText) parts.push(memoryData.userText);

            parts.push(`══════════════════════════════════════════════\nSELF-EVOLUTION (自进化指引)\n══════════════════════════════════════════════\n- 使用 memory 工具保存重要事实、经验教训和用户偏好，下次对话自动生效\n- 完成复杂任务后，考虑使用 skill_manage 工具创建可复用技能\n- 技能通过关键词触发，帮助你在类似场景下更快响应\n- memory 目标: memory=环境事实/经验, user=用户偏好/画像`);

            return parts.length > 0 ? parts.join('\n\n') : null;
        },

        async loadMemoryForPrompt() {
            try {
                const selfEvolutionAPI = window.selfEvolutionAPI;
                if (!selfEvolutionAPI) return;
                const data = await selfEvolutionAPI.memoryRead();
                this._cachedMemoryPrompt = data;
            } catch (e) {
                console.warn('Failed to load memory for prompt:', e);
            }
        },

        /**
         * 初始化 Agent 看板
         */
        initAgent() {
            this.$reset();
            const states = ref(["PROMPT", "BACKUP"]);
            const changeState = (e, colIndex) => {
                console.log(e)
                if (e.added || e.moved) {
                    const column = this.columns[colIndex];
                    const state = column.key;
                    for (let i = 0; i < column.cards.length; i++) {
                        column.cards[i].order = i;
                        column.cards[i].state = state;
                    }
                }
            };

            states.value.forEach((state, index) => {
                this.columns.push({
                    key: state,
                    cards: [],
                    isAddVisible: false,
                    callback: (e) => changeState(e, index),
                });
            });

            this.parseCards([
                {
                    id: 1,
                    title: "Prompt 1",
                    description: "",
                    state: "PROMPT",
                },
            ])
        },

        /**
         * 解析卡片数据到各列
         * @param {Array} cards - 卡片数组
         */
        parseCards(cards) {
            if (!cards) return this.columns.map((column) => (column.cards = []));

            this.columns.forEach((column) => {
                column.cards = cards
                    .filter((card) => card.state === column.key)
                    .sort((a, b) => (a.order < b.order ? -1 : 0));
            });
        },
    },
});

// ==========================================================================
// Setting Store - 应用设置管理
// ==========================================================================

/**
 * Setting Store
 * 管理 UI 设置、MCP 服务器配置、技能管理、Registry 状态等
 */
const MIN_PANEL_RATIO = 20;
const MAX_PANEL_RATIO = 80;
const DEFAULT_PANEL_RATIO = 58;

const useSettingStore = defineStore("settingStore", {
    state: () => ({
        /** @type {number} 输入框行数 */
        inputRow: 1,
        /** @type {number} 头像大小 */
        avatarSize: 24,
        /** @type {boolean} 配置对话框 */
        configDialog: false,
        /** @type {boolean} 历史记录对话框 */
        configHistory: false,
        /** @type {boolean} Agent 对话框 */
        agentDialog: false,
        /** @type {boolean} API Key 显示/隐藏 */
        apiKeyShow: false,
        /** @type {boolean} 工具箱显示 */
        toolboxShow: false,
        /** @type {boolean} 字体状态 */
        fontStatus: false,

        // MCP Server 管理（统一面板）
        /** @type {boolean} MCP 管理面板 */
        mcpManageDialog: false,
        /** @type {string} MCP 管理标签页 */
        mcpManageTab: 'servers',
        /** @type {string} MCP 搜索关键词 */
        mcpSearchQuery: '',
        /** @type {string} MCP 状态筛选 */
        mcpStatusFilter: 'all',
        /** @type {string|null} 当前展开的服务器名 */
        mcpExpandedServer: null,

        // MCP 服务器列表管理
        /** @type {Array} 已配置的服务器列表 */
        mcpServersList: [],
        /** @type {Object} 服务器状态映射 */
        mcpServerStatus: {},
        /** @type {Array} 正在测试的服务器 */
        mcpTestingServers: [],
        /** @type {Object} 服务器禁用状态映射 */
        mcpServerDisabled: {},

        // MCP 服务器配置查看器
        /** @type {boolean} 配置查看器对话框 */
        mcpConfigViewerDialog: false,
        /** @type {Object|null} 正在查看的服务器 */
        mcpConfigViewerServer: null,

        // MCP 删除确认
        /** @type {boolean} 删除确认对话框 */
        mcpDeleteConfirmDialog: false,
        /** @type {string} 待删除的服务器名 */
        mcpDeleteTarget: '',

        // MCP 添加服务器 - 表单模式
        /** @type {string} 添加模式标签页 */
        mcpAddTab: 'form',
        /** @type {string} 表单 - 服务器名称 */
        mcpFormName: '',
        /** @type {string} 表单 - 传输类型 */
        mcpFormTransport: 'stdio',
        /** @type {string} 表单 - 命令 */
        mcpFormCommand: '',
        /** @type {Array} 表单 - 参数列表 */
        mcpFormArgs: [''],
        /** @type {Array} 表单 - 环境变量 [{key, value}] */
        mcpFormEnv: [],
        /** @type {string} 表单 - URL */
        mcpFormUrl: '',
        /** @type {Array} 表单 - 请求头 [{key, value}] */
        mcpFormHeaders: [],

        // MCP 添加服务器 - JSON 导入模式
        /** @type {string} MCP JSON 配置 */
        mcpJsonConfig: '',
        /** @type {string} MCP JSON 错误 */
        mcpJsonError: '',
        /** @type {Array} 提取的 MCP 服务器 */
        extractedMcpServers: [],
        /** @type {Array} 选中的 MCP 服务器索引 */
        selectedMcpServers: [],

        // MCP 编辑服务器
        /** @type {boolean} 编辑对话框 */
        mcpEditDialog: false,
        /** @type {string} 编辑 - 服务器名称 */
        mcpEditName: '',
        /** @type {Object} 编辑 - 原始配置 */
        mcpEditOriginalConfig: null,

        // 技能管理
        /** @type {boolean} 技能对话框 */
        skillDialog: false,
        /** @type {string} 技能标签页 */
        skillTab: 'registry',
        /** @type {boolean} 技能导入对话框 */
        skillImportDialog: false,
        /** @type {string} 技能导入 JSON */
        skillImportJson: '',
        /** @type {string} 技能导入错误 */
        skillImportError: '',
        /** @type {string} 技能导入标签页 */
        skillImportTab: 'json',
        /** @type {File|null} 技能包文件 */
        skillPackFile: null,
        /** @type {boolean} 技能拖拽悬停 */
        skillDragOver: false,

        // Registry Manager 状态
        /** @type {boolean} Registry 是否运行 */
        registryRunning: false,
        /** @type {string} Registry URL */
        registryUrl: '',
        /** @type {File|null} Registry ZIP 文件 */
        registryZipFile: null,
        /** @type {boolean} Registry 是否处理中 */
        registryProcessing: false,
        /** @type {string} Registry 日志 */
        registryLog: '',
        /** @type {number} Registry 进度 */
        registryProgress: 0,
        /** @type {string} Registry 进度文本 */
        registryProgressText: '',
        /** @type {Object} Registry 通知 */
        registryNotification: {
            show: false,
            message: '',
            type: 'success'
        },

        /** @type {string} 当前活动面板 */
        activePanel: 'chat',
        /** @type {boolean} 面板切换中 */
        panelTransitioning: false,
        /** @type {number} 聊天面板列数（兼容字段，从 panelRatio 反算） */
        chatPanelCols: 7,
        /** @type {number} 功能面板列数（兼容字段，从 panelRatio 反算） */
        functionPanelCols: 5,

        /** @type {string} 功能面板内当前 tab: 'function' | 'workspace' | 'git' */
        functionTab: 'function',
        /** @type {boolean} 工作目录侧边栏是否折叠 */
        sidebarCollapsed: false,

        /** @type {Object<string, number>} 各页签左侧面板占比百分比，按 'function'/'workspace'/'git' 独立管理 */
        panelRatio: { function: 58, workspace: 58, git: 58 },
        /** @type {Object<string, boolean>} 各页签面板收起状态 */
        panelCollapsed: { function: false, workspace: false, git: false },
        /** @type {Object<string, number>} 各页签收起前的比例记忆 */
        panelRatioMemory: { function: 58, workspace: 58, git: 58 },

        // LSP 语言服务器配置
        /** @type {boolean} LSP 配置对话框 */
        lspConfigDialog: false,
        /** @type {Object} LSP 配置数据 */
        lspConfigData: null,
        /** @type {Object<string, string>} LSP 服务器状态映射 */
        lspServerStatus: {},
        /** @type {string} LSP 导入提示消息 */
        lspImportMsg: '',
        /** @type {boolean} LSP 导入是否成功 */
        lspImportSuccess: false,
    }),

    getters: {
        /**
         * 左侧列值 - 根据活动面板动态计算（兼容字段，从 panelRatio 反算）
         */
        leftColValue(state) {
            const tab = state.functionTab;
            const ratio = state.panelCollapsed[tab] ? 0 : state.panelRatio[tab];
            return Math.round(ratio / 100 * 12);
        },
        /**
         * 右侧列值 - 根据活动面板动态计算（兼容字段，从 panelRatio 反算）
         */
        rightColValue(state) {
            const tab = state.functionTab;
            const ratio = state.panelCollapsed[tab] ? 100 : (100 - state.panelRatio[tab]);
            return Math.round(ratio / 100 * 12);
        },
        /**
         * 获取指定页签的左侧面板占比百分比
         */
        getPanelRatio(state) {
            return (tab) => {
                const t = tab || state.functionTab;
                return state.panelCollapsed[t] ? 0 : state.panelRatio[t];
            };
        },
        /**
         * 获取指定页签的面板收起状态
         */
        isPanelCollapsed(state) {
            return (tab) => {
                const t = tab || state.functionTab;
                return state.panelCollapsed[t];
            };
        },
        filteredMcpServers(state) {
            let list = state.mcpServersList;
            if (state.mcpSearchQuery) {
                const q = state.mcpSearchQuery.toLowerCase();
                list = list.filter(s => s.name.toLowerCase().includes(q));
            }
            if (state.mcpStatusFilter !== 'all') {
                list = list.filter(s => {
                    if (state.mcpStatusFilter === 'disabled') return state.mcpServerDisabled[s.name];
                    if (state.mcpStatusFilter === 'available') return !state.mcpServerDisabled[s.name] && state.mcpServerStatus[s.name] === 'available';
                    if (state.mcpStatusFilter === 'unavailable') return !state.mcpServerDisabled[s.name] && (state.mcpServerStatus[s.name] === 'unavailable' || state.mcpServerStatus[s.name] === 'unknown');
                    return true;
                });
            }
            return list;
        },
        mcpStats(state) {
            const total = state.mcpServersList.length;
            const available = state.mcpServersList.filter(s => !state.mcpServerDisabled[s.name] && state.mcpServerStatus[s.name] === 'available').length;
            const unavailable = state.mcpServersList.filter(s => !state.mcpServerDisabled[s.name] && state.mcpServerStatus[s.name] !== 'available' && state.mcpServerStatus[s.name] !== 'testing').length;
            const disabled = state.mcpServersList.filter(s => state.mcpServerDisabled[s.name]).length;
            return { total, available, unavailable, disabled };
        }
    },

    actions: {
        /**
         * 切换活动面板（聊天/功能）
         */
        switchPanel() {
            this.panelTransitioning = true;
            this.activePanel = this.activePanel === 'chat' ? 'function' : 'chat';
            setTimeout(() => { this.panelTransitioning = false; }, 300);
        },

        /**
         * 设置功能面板内的 tab（功能 / 工作目录）
         */
        setFunctionTab(tab) {
            this.functionTab = tab;
        },

        /**
         * 切换侧边栏折叠状态
         */
        toggleSidebar() {
            this.sidebarCollapsed = !this.sidebarCollapsed;
        },

        /**
         * 设置指定页签的面板比例
         */
        setPanelRatio(tab, ratio) {
            const t = tab || this.functionTab;
            const clamped = Math.max(MIN_PANEL_RATIO, Math.min(MAX_PANEL_RATIO, ratio));
            this.panelRatio[t] = clamped;
        },

        /**
         * 切换面板收起/展开（Ctrl+B）
         */
        togglePanelCollapsed(tab) {
            const t = tab || this.functionTab;
            if (this.panelCollapsed[t]) {
                const restored = this.panelRatioMemory[t] || DEFAULT_PANEL_RATIO;
                this.panelRatio[t] = restored;
                this.panelCollapsed[t] = false;
            } else {
                this.panelRatioMemory[t] = this.panelRatio[t];
                this.panelCollapsed[t] = true;
            }
        },

        /**
         * 持久化面板配置到主进程
         */
        persistPanelConfig() {
            if (!window.panelConfigAPI?.save) return;
            const snapshot = {
                panelRatio: { ...this.panelRatio },
                panelCollapsed: { ...this.panelCollapsed },
                panelRatioMemory: { ...this.panelRatioMemory },
            };
            window.panelConfigAPI.save(snapshot).catch(() => {});
        },

        async loadLspConfig() {
            try {
                if (!window.LSPConfigManager) return;
                this.lspConfigData = await window.LSPConfigManager.loadConfig();
            } catch (e) {
                console.error('Failed to load LSP config:', e);
            }
        },

        async saveLspConfig(config) {
            try {
                if (!window.LSPConfigManager) return { success: false };
                const result = await window.LSPConfigManager.saveConfig(config);
                if (result && result.success) {
                    this.lspConfigData = config;
                }
                return result;
            } catch (e) {
                return { success: false, error: String(e) };
            }
        },

        async importLspPlugin(fileData) {
            try {
                if (!window.lspPluginAPI) return { success: false, error: 'lspPluginAPI not available' };
                const result = await window.lspPluginAPI.importConfig(fileData);
                if (result && result.success) {
                    await this.loadLspConfig();
                }
                return result;
            } catch (e) {
                return { success: false, error: String(e) };
            }
        },

        async exportLspPlugin(language) {
            try {
                if (!window.lspPluginAPI) return { success: false, error: 'lspPluginAPI not available' };
                return await window.lspPluginAPI.exportConfig(language);
            } catch (e) {
                return { success: false, error: String(e) };
            }
        },

        async uninstallLspPlugin(language) {
            try {
                if (!window.lspPluginAPI) return { success: false, error: 'lspPluginAPI not available' };
                const result = await window.lspPluginAPI.uninstall(language);
                if (result && result.success) {
                    await this.loadLspConfig();
                }
                return result;
            } catch (e) {
                return { success: false, error: String(e) };
            }
        },

        getLspStatus(language) {
            if (!window.LSPServerStatusManager) return 'stopped';
            return window.LSPServerStatusManager.getStatus(language);
        },

        async startLspServer(language) {
            if (!window.LSPServerStatusManager) return false;
            return await window.LSPServerStatusManager.startServer(language);
        },

        async stopLspServer(language) {
            if (!window.LSPServerStatusManager) return false;
            return await window.LSPServerStatusManager.stopServer(language);
        },

        async loadPanelConfig() {
            try {
                if (!window.panelConfigAPI?.load) return;
                const data = await window.panelConfigAPI.load();
                if (data) {
                    if (data.panelRatio) this.panelRatio = { ...this.panelRatio, ...data.panelRatio };
                    if (data.panelCollapsed) this.panelCollapsed = { ...this.panelCollapsed, ...data.panelCollapsed };
                    if (data.panelRatioMemory) this.panelRatioMemory = { ...this.panelRatioMemory, ...data.panelRatioMemory };
                }
            } catch (e) {
                console.error('Failed to load panel config:', e);
            }
        },

        /**
         * 从主进程加载面板配置
         */
        async loadPanelConfig() {
            try {
                if (!window.electronAPI?.invoke) return;
                const data = await window.electronAPI.invoke('panel-config:load');
                if (data) {
                    if (data.panelRatio) this.panelRatio = { ...this.panelRatio, ...data.panelRatio };
                    if (data.panelCollapsed) this.panelCollapsed = { ...this.panelCollapsed, ...data.panelCollapsed };
                    if (data.panelRatioMemory) this.panelRatioMemory = { ...this.panelRatioMemory, ...data.panelRatioMemory };
                }
            } catch (e) {
                console.error('Failed to load panel config:', e);
            }
        },

        /**
         * 打开配置对话框
         */
        initDialog() {
            this.apiKeyShow = false;
            this.configDialog = true;
        },

        /**
         * 设置输入框行数
         * @param {number} int - 行数
         * @param {number} timeout - 延迟毫秒
         */
        setInputRow(int, timeout) {
            setTimeout(() => {
                this.inputRow = int
            }, timeout);
        },

        /**
         * 重置 MCP 字段
         */
        resetMcpFields() {
            this.mcpFormName = '';
            this.mcpFormTransport = 'stdio';
            this.mcpFormCommand = '';
            this.mcpFormArgs = [''];
            this.mcpFormEnv = [];
            this.mcpFormUrl = '';
            this.mcpFormHeaders = [];
        },

        resetMcpJsonFields() {
            this.mcpJsonConfig = '';
            this.mcpJsonError = '';
            this.extractedMcpServers = [];
            this.selectedMcpServers = [];
        },

        openMcpManage() {
            this.mcpManageDialog = true;
            this.mcpManageTab = 'servers';
            this.mcpExpandedServer = null;
            this.refreshMcpServersList();
        },

        toggleMcpServerExpand(serverName) {
            this.mcpExpandedServer = this.mcpExpandedServer === serverName ? null : serverName;
        },

        getMcpServerToolCount(serverName) {
            const mcpStore = useMcpStore();
            const servers = mcpStore.getServers;
            if (servers && servers[serverName] && typeof servers[serverName].tools?.list === 'function') {
                return -1;
            }
            return 0;
        },

        async loadServerTools(serverName) {
            const mcpStore = useMcpStore();
            const servers = mcpStore.getServers;
            if (servers && servers[serverName] && typeof servers[serverName].tools?.list === 'function') {
                try {
                    const result = await servers[serverName].tools.list();
                    return result && Array.isArray(result.tools) ? result.tools : [];
                } catch (e) {
                    console.error(`Error loading tools for ${serverName}:`, e);
                    return [];
                }
            }
            return [];
        },


        async addMcpServerFromForm() {
            if (!this.mcpFormName.trim()) {
                useSnackbarStore().showWarningMessage(this.$t ? this.$t('$vuetify.dataIterator.mcp.serverNameRequired') : 'Server name is required');
                return false;
            }
            const exists = this.mcpServersList.some(s => s.name === this.mcpFormName);
            if (exists) {
                useSnackbarStore().showWarningMessage(this.$t ? this.$t('$vuetify.dataIterator.mcp.serverExists') : 'Server name already exists');
                return false;
            }

            let serverConfig = {};
            if (this.mcpFormTransport === 'stdio') {
                if (!this.mcpFormCommand.trim()) {
                    useSnackbarStore().showWarningMessage(this.$t ? this.$t('$vuetify.dataIterator.mcp.commandRequired') : 'Command is required');
                    return false;
                }
                serverConfig = {
                    type: 'local',
                    command: this.mcpFormCommand,
                    args: this.mcpFormArgs.filter(a => a.trim()).length > 0 ? this.mcpFormArgs.filter(a => a.trim()) : undefined,
                    env: this.mcpFormEnv.length > 0 ? Object.fromEntries(this.mcpFormEnv.filter(e => e.key.trim()).map(e => [e.key, e.value])) : undefined,
                };
            } else {
                if (!this.mcpFormUrl.trim()) {
                    useSnackbarStore().showWarningMessage(this.$t ? this.$t('$vuetify.dataIterator.mcp.urlRequired') : 'URL is required');
                    return false;
                }
                serverConfig = {
                    type: 'http',
                    url: this.mcpFormUrl,
                    transport: 'sse',
                    headers: this.mcpFormHeaders.length > 0 ? Object.fromEntries(this.mcpFormHeaders.filter(h => h.key.trim()).map(h => [h.key, h.value])) : undefined,
                };
            }

            const serializableConfig = JSON.parse(JSON.stringify(serverConfig));
            const serversToInitialize = [{ name: this.mcpFormName, config: serializableConfig }];

            const dynamicServers = JSON.parse(sessionStorage.getItem('dynamicMcpServers') || '{}');
            dynamicServers[this.mcpFormName] = serverConfig;
            sessionStorage.setItem('dynamicMcpServers', JSON.stringify(dynamicServers));

            this.resetMcpFields();
            this.mcpManageTab = 'servers';
            await this.initializeServersAndRefresh(serversToInitialize);
            return true;
        },

        async toggleMcpServerEnabled(serverName) {
            const newDisabled = !this.mcpServerDisabled[serverName];
            this.mcpServerDisabled[serverName] = newDisabled;

            const disabledServers = JSON.parse(sessionStorage.getItem('mcpServerDisabled') || '{}');
            disabledServers[serverName] = newDisabled;
            sessionStorage.setItem('mcpServerDisabled', JSON.stringify(disabledServers));

            const snackbarStore = useSnackbarStore();
            const statusText = newDisabled ? 'disabled' : 'enabled';
            snackbarStore.showSuccessMessage(`Server ${serverName} ${statusText}`);
        },

        loadDisabledState() {
            const disabledServers = JSON.parse(sessionStorage.getItem('mcpServerDisabled') || '{}');
            this.mcpServerDisabled = disabledServers;
        },

        /**
         * 解析并显示 MCP 服务器配置
         */
        parseAndShowMcpServers() {
            this.mcpJsonError = '';
            this.extractedMcpServers = [];
            this.selectedMcpServers = [];

            if (!this.mcpJsonConfig.trim()) {

                return;
            }

            try {
                const jsonData = JSON.parse(this.mcpJsonConfig);
                let servers = jsonData.mcpServers || jsonData;

                if (!servers || typeof servers !== 'object') {
                    this.mcpJsonError = 'No valid MCP servers found in the JSON';
                    return;
                }

                for (const [serverName, serverConfig] of Object.entries(servers)) {
                    if (serverConfig && typeof serverConfig === 'object') {
                        if (serverConfig.url) {
                            this.extractedMcpServers.push({
                                name: serverName,
                                type: 'http',
                                url: serverConfig.url,
                                config: serverConfig
                            });
                        } else if (serverConfig.command) {
                            const args = serverConfig.args || [];
                            this.extractedMcpServers.push({
                                name: serverName,
                                type: 'local',
                                command: serverConfig.command,
                                args: Array.isArray(args) ? args : [args],
                                config: serverConfig
                            });
                        }
                    }
                }

                if (this.extractedMcpServers.length === 0) {
                    this.mcpJsonError = 'No valid MCP servers found (each server must have a "url" or "command" property)';
                    return;
                }

                this.selectedMcpServers = this.extractedMcpServers.map((_, idx) => idx);
            } catch (error) {
                this.mcpJsonError = `Invalid JSON: ${error.message}`;
            }
        },

        /**
         * 添加提取的 MCP 服务器
         */
        addExtractedMcpServers() {
            let frontendSkipCount = 0;
            const serversToInitialize = [];

            for (const idx of this.selectedMcpServers) {
                const server = this.extractedMcpServers[idx];
                if (server) {
                    if (this.mcpServersList.some(s => s.name === server.name)) {
                        frontendSkipCount++;
                        continue;
                    }

                    const serializableConfig = JSON.parse(JSON.stringify(server.config));
                    serializableConfig.type = server.type;

                    const dynamicServers = JSON.parse(sessionStorage.getItem('dynamicMcpServers') || '{}');
                    dynamicServers[server.name] = serializableConfig;
                    sessionStorage.setItem('dynamicMcpServers', JSON.stringify(dynamicServers));

                    serversToInitialize.push({
                        name: server.name,
                        config: serializableConfig
                    });
                }
            }

            console.log(`Added ${serversToInitialize.length} MCP server(s), ${frontendSkipCount} skipped (duplicate)`);

            this.mcpJsonConfig = '';
            this.mcpJsonError = '';
            this.extractedMcpServers = [];
            this.selectedMcpServers = [];
            this.mcpManageTab = 'servers';
            this.initializeServersAndRefresh(serversToInitialize, frontendSkipCount);
        },

        /**
         * 初始化服务器并刷新列表
         * @param {Array} serversToInitialize - 待初始化的服务器列表
         */
        async initializeServersAndRefresh(serversToInitialize, frontendSkipCount = 0) {
            try {
                console.log('Initializing servers dynamically:', serversToInitialize);
                const snackbarStore = useSnackbarStore();

                let successCount = 0;
                let skipCount = 0;

                for (const serverInfo of serversToInitialize) {
                    try {
                        const result = await window.initializeMcpServer(serverInfo.name, serverInfo.config);
                        if (result.success) {
                            console.log(`Server ${serverInfo.name} initialized successfully`, result);
                            successCount++;
                        } else {
                            if (result.message && result.message.includes('already exists')) {
                                console.log(`Server ${serverInfo.name} already initialized, skipping`);
                                skipCount++;
                            } else {
                                console.error(`Failed to initialize server ${serverInfo.name}:`, result.message);
                            }
                        }
                    } catch (error) {
                        console.error(`Error initializing server ${serverInfo.name}:`, error);
                    }
                }

                const totalSkipCount = skipCount + frontendSkipCount;
                if (successCount > 0 || totalSkipCount > 0) {
                    console.log(`Initialization complete: ${successCount} new, ${totalSkipCount} skipped (already existed).`);
                    let message = `Successfully registered ${successCount} MCP server(s)!`;
                    if (totalSkipCount > 0) {
                        message = `${successCount} new, ${totalSkipCount} already existed and skipped.`;
                    }
                    snackbarStore.showSuccessMessage(message);

                    await window.updateMcpServersAPI(false);
                    this.refreshMcpServersList();
                    const mcpStore = useMcpStore();
                    await mcpStore.updateServers();
                    await mcpStore.loadTools();
                } else {
                    snackbarStore.showWarningMessage('No servers to initialize');
                }
            } catch (error) {
                console.error('Error during server initialization:', error);
                const snackbarStore = useSnackbarStore();
                snackbarStore.showErrorMessage(`Error initializing servers: ${error.message}`);
            }
        },

        /**
         * 刷新 MCP 服务器列表
         */
        refreshMcpServersList() {
            this.loadDisabledState();
            useMcpStore().getServersList().then(serversList => {
                const prevServerNames = new Set(this.mcpServersList.map(s => s.name));
                // Deduplication is guaranteed by getServersList() using Map
                this.mcpServersList = [...serversList];

                for (const server of this.mcpServersList) {
                    if (!this.mcpServerStatus.hasOwnProperty(server.name)) {
                        this.mcpServerStatus[server.name] = 'unknown';
                    }
                    if (!prevServerNames.has(server.name)) {
                        this.mcpServerStatus[server.name] = 'available';
                        if (this.mcpServerDisabled[server.name] === undefined) {
                            this.mcpServerDisabled[server.name] = false;
                            const disabledServers = JSON.parse(sessionStorage.getItem('mcpServerDisabled') || '{}');
                            disabledServers[server.name] = false;
                            sessionStorage.setItem('mcpServerDisabled', JSON.stringify(disabledServers));
                        }
                    }
                }

                console.log('MCP Servers List Updated:', this.mcpServersList);

                const mcpStore = useMcpStore();
                mcpStore.updateServers();
            }).catch(error => {
                console.error('Error refreshing MCP servers list:', error);
            });
        },

        /**
         * 显示 MCP 服务器配置
         * @param {Object} server - 服务器对象
         */
        showMcpServerConfig(server) {
            this.mcpConfigViewerServer = server;
            this.mcpConfigViewerDialog = true;
        },

        /**
         * 测试 MCP 服务器连接
         * @param {string} serverName - 服务器名称
         */
        testMcpServer(serverName) {
            if (this.mcpTestingServers.includes(serverName)) {
                return;
            }

            this.mcpTestingServers.push(serverName);
            this.mcpServerStatus[serverName] = 'testing';

            useMcpStore().testServer(serverName).then(result => {
                this.mcpServerStatus[serverName] = result.available ? 'available' : 'unavailable';
                this.mcpTestingServers = this.mcpTestingServers.filter(s => s !== serverName);

                if (result.message) {
                    console.log(`Server ${serverName}: ${result.message}`);
                }
            }).catch(err => {
                this.mcpServerStatus[serverName] = 'unavailable';
                this.mcpTestingServers = this.mcpTestingServers.filter(s => s !== serverName);
                console.error(`Error testing server ${serverName}:`, err);
            });
        },

        /**
         * 删除 MCP 服务器
         * @param {string} serverName - 服务器名称
         */
        deleteMcpServer(serverName) {
            this.mcpDeleteTarget = serverName;
            this.mcpDeleteConfirmDialog = true;
        },

        confirmDeleteMcpServer() {
            const serverName = this.mcpDeleteTarget;
            this.mcpDeleteConfirmDialog = false;
            if (!serverName) return;

            useMcpStore().deleteServer(serverName);

            const dynamicServers = JSON.parse(sessionStorage.getItem('dynamicMcpServers') || '{}');
            delete dynamicServers[serverName];
            sessionStorage.setItem('dynamicMcpServers', JSON.stringify(dynamicServers));

            window.deleteMcpServer(serverName).then(result => {
                if (result.success) {
                    console.log(`Server ${serverName} deleted successfully:`, result.message);
                    const snackbarStore = useSnackbarStore();
                    snackbarStore.showSuccessMessage(`Server "${serverName}" deleted`);
                } else {
                    console.error(`Failed to delete server ${serverName}:`, result.message);
                }
            }).catch(error => {
                console.error(`Error deleting server ${serverName}:`, error);
            });

            this.refreshMcpServersList();
            delete this.mcpServerStatus[serverName];
            this.mcpDeleteTarget = '';
        },

        openMcpEdit(server) {
            this.mcpEditName = server.name;
            this.mcpEditOriginalConfig = JSON.stringify(server.config, null, 2);
            this.mcpEditDialog = true;
        },

        async saveMcpEdit() {
            const serverName = this.mcpEditName;
            if (!serverName) return;

            let parsedConfig;
            try {
                parsedConfig = JSON.parse(this.mcpEditOriginalConfig);
            } catch (e) {
                useSnackbarStore().showErrorMessage('Invalid JSON configuration');
                return;
            }

            await window.deleteMcpServer(serverName);

            const dynamicServers = JSON.parse(sessionStorage.getItem('dynamicMcpServers') || '{}');
            delete dynamicServers[serverName];

            const serializableConfig = JSON.parse(JSON.stringify(parsedConfig));
            serializableConfig.type = serializableConfig.url ? 'http' : 'local';

            dynamicServers[serverName] = serializableConfig;
            sessionStorage.setItem('dynamicMcpServers', JSON.stringify(dynamicServers));

            const serversToInitialize = [{ name: serverName, config: serializableConfig }];
            this.mcpEditDialog = false;
            await this.initializeServersAndRefresh(serversToInitialize);
        },

        // ======================================================================
        // Registry Manager 方法
        // ======================================================================

        /**
         * 启动内部 npm 仓库
         */
        async startRegistry() {
            try {
                this.addRegistryLog('正在启动内部npm仓库...');
                const result = await window.registryAPI.start();

                if (result.success) {
                    this.addRegistryLog('内部npm仓库启动成功');
                    this.showRegistryNotification('内部npm仓库启动成功', true);
                } else {
                    this.addRegistryLog(`内部npm仓库启动失败: ${result.message}`);
                    this.showRegistryNotification('内部npm仓库启动失败', false);
                }

                await this.updateRegistryStatus();
            } catch (error) {
                this.addRegistryLog(`启动仓库时出错: ${error.message}`);
                this.showRegistryNotification('启动仓库时出错', false);
            }
        },

        /**
         * 停止内部 npm 仓库
         */
        async stopRegistry() {
            try {
                this.addRegistryLog('正在停止内部npm仓库...');
                const result = await window.registryAPI.stop();

                if (result.success) {
                    this.addRegistryLog('内部npm仓库已停止');
                    this.showRegistryNotification('内部npm仓库已停止', true);
                } else {
                    this.addRegistryLog(`停止内部npm仓库失败: ${result.message}`);
                    this.showRegistryNotification('停止内部npm仓库失败', false);
                }

                await this.updateRegistryStatus();
            } catch (error) {
                this.addRegistryLog(`停止仓库时出错: ${error.message}`);
                this.showRegistryNotification('停止仓库时出错', false);
            }
        },

        /**
         * 更新 Registry 状态
         */
        async updateRegistryStatus() {
            try {
                const status = await window.registryAPI.status();
                this.registryRunning = status.running;
                this.registryUrl = status.url || '';
                this.addRegistryLog(`状态更新 ${status.running ? '运行中' : '已停止'}`);
            } catch (error) {
                this.addRegistryLog(`获取状态失败 ${error.message}`);
                this.showRegistryNotification('获取仓库状态失败', false);
            }
        },

        /**
         * 处理 Registry 依赖包
         */
        async processRegistryDependencies() {
            if (!this.registryZipFile) {
                this.showRegistryNotification('请选择一个zip文件', false);
                return;
            }

            try {
                this.addRegistryLog(`正在处理依赖包 ${this.registryZipFile.name}`);
                this.registryProcessing = true;
                this.updateRegistryProgress(5, '准备处理依赖包...');

                const arrayBuffer = await this.registryZipFile.arrayBuffer();
                const uint8Array = new Uint8Array(arrayBuffer);

                this.updateRegistryProgress(10, '正在上传文件...');
                const result = await window.registryAPI.processDependencies({
                    name: this.registryZipFile.name,
                    data: Array.from(uint8Array)
                });

                if (result.success) {
                    this.updateRegistryProgress(100, '依赖包处理完成');
                    this.addRegistryLog('依赖包处理成功');
                    this.showRegistryNotification('依赖包处理成功', true);
                } else {
                    this.addRegistryLog(`依赖包处理失败: ${result.message}`);
                    this.showRegistryNotification('依赖包处理失败', false);
                    this.updateRegistryProgress(0, '处理失败');
                }
            } catch (error) {
                this.addRegistryLog(`处理依赖包时出错: ${error.message}`);
                this.showRegistryNotification('处理依赖包时出错', false);
                this.updateRegistryProgress(0, '处理出错');
            } finally {
                this.registryProcessing = false;
            }
        },

        // ======================================================================
        // Registry Manager 辅助方法
        // ======================================================================

        /**
         * 添加 Registry 日志
         * @param {string} message - 日志消息
         */
        addRegistryLog(message) {
            const timestamp = new Date().toLocaleTimeString();
            this.registryLog += `[${timestamp}] ${message}\n`;
        },

        /**
         * 更新 Registry 进度
         * @param {number} value - 进度值 (0-100)
         * @param {string} text - 进度文本
         */
        updateRegistryProgress(value, text) {
            this.registryProgress = value;
            this.registryProgressText = text;
        },

        /**
         * 显示 Registry 通知
         * @param {string} message - 通知消息
         * @param {boolean} isSuccess - 是否成功
         */
        showRegistryNotification(message, isSuccess = true) {
            this.registryNotification.message = message;
            this.registryNotification.type = isSuccess ? 'success' : 'error';
            this.registryNotification.show = true;
        }
    },
});

// ==========================================================================
// Resource Store - MCP 资源管理
// ==========================================================================

/**
 * Resource Store
 * 管理 MCP 服务器的资源列表和模板
 */
const useResourceStore = defineStore("resourceStore", {
    state: () => ({
        /** @type {boolean} 资源对话框 */
        resourceDialog: false,
        /** @type {string|null} 当前标签页 */
        tab: null,
        /** @type {Array} 资源列表 */
        resourceList: [],
        /** @type {Array} 资源模板列表 */
        resourceTemplatesList: [],
        /** @type {boolean} 模板加载中 */
        loadingTemplates: false,
        /** @type {boolean} 资源加载中 */
        loadingResources: false,
    }),

    actions: {
        /**
         * 加载资源模板
         * @param {Function} resource_function - 资源获取函数
         */
        loadTemplates: function (resource_function) {
            this.loadingTemplates = true
            try {
                resource_function().then((result) => {
                    console.log(result)
                    this.resourceTemplatesList = result.resourceTemplates
                    return
                })
            } catch (error) {
                console.error('Failed to load resource templates:', error);
            } finally {
                this.loadingTemplates = false;
            }
        },

        /**
         * 加载资源列表
         * @param {Function} resource_function - 资源获取函数
         */
        loadResources: function (resource_function) {
            this.loadingResources = true
            try {
                resource_function().then((result) => {
                    console.log(result)
                    this.resourceList = result.resources
                    return
                })
            } catch (error) {
                console.error('Failed to load resources:', error);
            } finally {
                this.loadingResources = false;
            }
        },
    },
});

// ==========================================================================
// Skill Store - 技能管理
// ==========================================================================

/**
 * Skill Store
 * 管理技能的注册、安装、配置、匹配和工作流编排
 */
const useSkillStore = defineStore("skillStore", {
    state: () => ({
        /** @type {Array} 仓库中的技能列表 */
        registrySkills: [],
        /** @type {Array} 已安装的技能列表 */
        installedSkills: [],
        /** @type {string} 技能搜索关键词 */
        skillSearchQuery: '',
        /** @type {string} 技能分类筛选 */
        skillCategoryFilter: 'all',
        /** @type {boolean} 仓库加载中 */
        loadingRegistry: false,
        /** @type {Object|null} 匹配到的技能 */
        matchedSkill: null,
        /** @type {boolean} 技能配置对话框 */
        skillConfigDialog: false,
        /** @type {Object|null} 技能配置目标 */
        skillConfigTarget: null,
        /** @type {string|null} 当前激活的技能 */
        activeSkill: null,
        /** @type {string} 当前激活技能的提示词 */
        activeSkillPrompt: '',
        /** @type {number|null} 匹配防抖定时器 */
        matchDebounceTimer: null,
        /** @type {Array} 工作流步骤 */
        workflowSteps: [],
        /** @type {number|null} 工作流拖拽索引 */
        workflowDragIndex: null,
        /** @type {Array} 编排方案列表 */
        workflows: [],
        /** @type {string|null} 当前选中的方案id */
        selectedWorkflowId: null,
        /** @type {string|null} 当前已运行的方案id */
        runningWorkflowId: null,
        /** @type {boolean} 脏态标记 */
        dirty: false,
        /** @type {Array|null} 当前编辑的步骤副本 */
        editingSteps: null,
        /** @type {boolean} 方案加载中 */
        loadingWorkflows: false,
        /** @type {boolean} 显示新建方案弹窗 */
        showCreateDialog: false,
        /** @type {string} 新建方案名称输入 */
        newWorkflowName: '',
        /** @type {boolean} 显示删除确认弹窗 */
        showDeleteConfirm: false,
        /** @type {boolean} 显示脏态切换弹窗 */
        showDirtyDialog: false,
        /** @type {Function|null} 脏态弹窗确认后的回调 */
        dirtyDialogCallback: null,
        /** @type {boolean} 显示重命名弹窗 */
        showRenameDialog: false,
        /** @type {string} 重命名输入值 */
        renameInput: '',
        /** @type {boolean} 显示历史面板 */
        showHistoryPanel: false,
        /** @type {Array} 版本历史列表 */
        workflowVersions: [],
        /** @type {Array} 撤销栈 */
        undoStack: [],
        /** @type {Array} 重做栈 */
        redoStack: [],
    }),

    getters: {
        /**
         * 根据搜索和分类筛选后的技能列表
         */
        filteredRegistrySkills(state) {
            let skills = state.registrySkills;
            if (state.skillCategoryFilter !== 'all') {
                skills = skills.filter(s => s.category === state.skillCategoryFilter);
            }
            if (state.skillSearchQuery) {
                const q = state.skillSearchQuery.toLowerCase();
                skills = skills.filter(s =>
                    s.name.toLowerCase().includes(q) ||
                    s.displayName.zh.includes(q) ||
                    s.displayName.en.toLowerCase().includes(q) ||
                    s.tags.some(t => t.toLowerCase().includes(q))
                );
            }
            return skills;
        },

        /**
         * 已安装技能名称列表
         */
        installedSkillNames(state) {
            return state.installedSkills.map(s => s.name);
        },

        /**
         * 技能分类列表
         */
        skillCategories(state) {
            const cats = new Set(state.registrySkills.map(s => s.category));
            return ['all', ...Array.from(cats)];
        },
    },

    actions: {
        /**
         * 获取已安装技能的深拷贝
         * @returns {Array}
         */
        _rawInstalled() {
            return JSON.parse(JSON.stringify(this.installedSkills));
        },

        /**
         * 加载仓库技能列表
         */
        async loadRegistrySkills() {
            this.loadingRegistry = true;
            try {
                this.registrySkills = await window.skillsAPI.listRegistry();
            } catch (error) {
                console.error('Failed to load registry skills:', error);
            } finally {
                this.loadingRegistry = false;
            }
        },

        /**
         * 安装技能
         * @param {string} name - 技能名称
         * @returns {Object} 安装结果
         */
        async installSkill(name) {
            try {
                const result = await window.skillsAPI.install(name, this._rawInstalled());
                if (result.success && result.installedSkills) {
                    this.installedSkills = result.installedSkills;
                }
                return result;
            } catch (error) {
                return { success: false, message: error.message };
            }
        },

        /**
         * 卸载技能
         * @param {string} name - 技能名称
         * @returns {Object} 卸载结果
         */
        async uninstallSkill(name) {
            try {
                const result = await window.skillsAPI.uninstall(name, this._rawInstalled());
                if (result.success && result.installedSkills) {
                    this.installedSkills = result.installedSkills;
                }
                return result;
            } catch (error) {
                return { success: false, message: error.message };
            }
        },

        /**
         * 切换技能启用状态
         * @param {string} name - 技能名称
         * @param {boolean} enabled - 是否启用
         * @returns {Object} 操作结果
         */
        async toggleSkill(name, enabled) {
            try {
                const result = await window.skillsAPI.toggle(name, enabled, this._rawInstalled());
                if (result.success && result.installedSkills) {
                    this.installedSkills = result.installedSkills;
                }
                return result;
            } catch (error) {
                return { success: false, message: error.message };
            }
        },

        /**
         * 更新技能配置
         * @param {string} name - 技能名称
         * @param {Object} config - 配置对象
         * @returns {Object} 操作结果
         */
        async updateSkillConfig(name, config) {
            try {
                const result = await window.skillsAPI.updateConfig(name, config, this._rawInstalled());
                if (result.success && result.installedSkills) {
                    this.installedSkills = result.installedSkills;
                }
                return result;
            } catch (error) {
                return { success: false, message: error.message };
            }
        },

        /**
         * 匹配技能
         * @param {string} input - 用户输入
         * @returns {Object|null} 匹配到的技能
         */
        async matchSkill(input) {
            try {
                this.matchedSkill = await window.skillsAPI.match(input, this._rawInstalled());
                return this.matchedSkill;
            } catch (error) {
                console.error('Failed to match skill:', error);
                return null;
            }
        },

        /**
         * 获取技能系统提示词
         * @param {string} name - 技能名称
         * @returns {string|null} 系统提示词
         */
        async getSkillSystemPrompt(name) {
            try {
                return await window.skillsAPI.getSystemPrompt(name, this._rawInstalled());
            } catch (error) {
                console.error('Failed to get skill system prompt:', error);
                return null;
            }
        },

        /**
         * 记录技能使用
         * @param {string} name - 技能名称
         */
        async recordSkillUsage(name) {
            try {
                const result = await window.skillsAPI.recordUsage(name, this._rawInstalled());
                if (result.installedSkills) {
                    this.installedSkills = result.installedSkills;
                }
            } catch (error) {
                console.error('Failed to record skill usage:', error);
            }
        },

        /**
         * 导出技能
         * @param {string} name - 技能名称
         * @returns {Object|null} 导出结果
         */
        async exportSkill(name) {
            try {
                return await window.skillsAPI.exportSkill(name);
            } catch (error) {
                console.error('Failed to export skill:', error);
                return null;
            }
        },

        /**
         * 导入技能（JSON 格式）
         * @param {string} manifestJson - 技能清单 JSON
         * @returns {Object} 导入结果
         */
        async importSkill(manifestJson) {
            try {
                const result = await window.skillsAPI.importSkill(manifestJson);
                if (result.success) {
                    await this.loadRegistrySkills();
                }
                return result;
            } catch (error) {
                return { success: false, message: error.message };
            }
        },

        /**
         * 导入技能包（.skill 文件）
         * @param {File} file - 技能包文件
         * @returns {Object} 导入结果
         */
        async importSkillPack(file) {
            try {
                if (!file) {
                    return { success: false, message: 'No file selected' };
                }
                const arrayBuffer = await file.arrayBuffer();
                const fileData = {
                    name: file.name,
                    data: Array.from(new Uint8Array(arrayBuffer))
                };
                const result = await window.skillsAPI.importPack(fileData);
                if (result.success) {
                    await this.loadRegistrySkills();
                }
                return result;
            } catch (error) {
                return { success: false, message: error.message || 'Failed to read file' };
            }
        },

        /**
         * 导出技能包
         * @param {Array} skillNames - 技能名称列表
         * @returns {Object} 导出结果
         */
        async exportSkillPack(skillNames) {
            try {
                const result = await window.skillsAPI.exportPack(skillNames);
                if (result.success && result.filePath) {
                    const data = await window.skillsAPI.readFileForExport(result.filePath);
                    if (data && data.length > 0) {
                        const blob = new Blob([new Uint8Array(data)], { type: 'application/zip' });
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement('a');
                        a.href = url;
                        a.download = `${skillNames.length === 1 ? skillNames[0] : 'skill-pack'}.skill`;
                        document.body.appendChild(a);
                        a.click();
                        document.body.removeChild(a);
                        URL.revokeObjectURL(url);
                    }
                }
                return result;
            } catch (error) {
                return { success: false, message: error.message || 'Failed to export' };
            }
        },

        /**
         * 激活技能
         * @param {string} name - 技能名称
         * @returns {boolean} 是否激活成功
         */
        async activateSkill(name) {
            try {
                const prompt = await window.skillsAPI.getSystemPrompt(name, this._rawInstalled());
                if (prompt) {
                    this.activeSkill = name;
                    this.activeSkillPrompt = prompt;
                    await this.recordSkillUsage(name);
                    return true;
                }
                return false;
            } catch (error) {
                console.error('Failed to activate skill:', error);
                return false;
            }
        },

        /**
         * 取消激活技能
         */
        deactivateSkill() {
            this.activeSkill = null;
            this.activeSkillPrompt = '';
        },

        /**
         * 匹配并建议技能（带防抖）
         * @param {string} input - 用户输入
         */
        async matchAndSuggest(input) {
            if (this.matchDebounceTimer) {
                clearTimeout(this.matchDebounceTimer);
            }
            this.matchDebounceTimer = setTimeout(async () => {
                if (!input || input.trim().length < 2) {
                    this.matchedSkill = null;
                    return;
                }
                try {
                    this.matchedSkill = await window.skillsAPI.match(input, this._rawInstalled());
                } catch (error) {
                    console.error('Failed to match skill:', error);
                    this.matchedSkill = null;
                }
            }, 500);
        },

        /**
         * 获取当前激活技能的清单
         * @returns {Object|null}
         */
        getActiveSkillManifest() {
            if (!this.activeSkill) return null;
            return this.registrySkills.find(s => s.name === this.activeSkill) || null;
        },

        /**
         * 重新排序工作流步骤
         * @param {number} fromIndex - 源索引
         * @param {number} toIndex - 目标索引
         */
        reorderWorkflowStep(fromIndex, toIndex) {
            if (fromIndex === null || fromIndex === toIndex) return;
            const step = this.workflowSteps.splice(fromIndex, 1)[0];
            this.workflowSteps.splice(toIndex, 0, step);
        },

        /**
         * 激活工作流 - 将所有步骤的提示词组合
         */
        async activateWorkflow() {
            if (this.workflowSteps.length === 0) return;
            const prompts = [];
            for (const stepName of this.workflowSteps) {
                try {
                    const prompt = await window.skillsAPI.getSystemPrompt(stepName, this._rawInstalled());
                    if (prompt) {
                        prompts.push(`[${stepName}]\n${prompt}`);
                        await this.recordSkillUsage(stepName);
                    }
                } catch (error) {
                    console.error(`Failed to get prompt for workflow step ${stepName}:`, error);
                }
            }
            if (prompts.length > 0) {
                this.activeSkill = this.workflowSteps.join(' → ');
                this.activeSkillPrompt = prompts.join('\n\n---\n\n');
            }
        },

        /**
         * 加载编排方案列表
         */
        async loadWorkflows() {
            this.loadingWorkflows = true;
            try {
                this.workflows = await window.workflowsAPI.list();
            } catch (error) {
                console.error('Failed to load workflows:', error);
                this.workflows = [];
            } finally {
                this.loadingWorkflows = false;
            }
        },

        /**
         * 选中方案，清空已运行状态
         * @param {string|null} id - 方案id
         */
        selectWorkflow(id) {
            this.selectedWorkflowId = id;
            this.runningWorkflowId = null;
            this.activeSkill = null;
            this.activeSkillPrompt = '';
            this.dirty = false;
            if (id) {
                const wf = this.workflows.find(w => w.id === id);
                this.editingSteps = wf ? JSON.parse(JSON.stringify(wf.steps)) : null;
            } else {
                this.editingSteps = null;
            }
        },

        /**
         * 标记脏态
         */
        markDirty() {
            this.dirty = true;
        },

        /**
         * 清除脏态
         */
        clearDirty() {
            this.dirty = false;
        },

        /**
         * 获取当前选中方案
         * @returns {Object|null}
         */
        selectedWorkflow() {
            if (!this.selectedWorkflowId) return null;
            return this.workflows.find(w => w.id === this.selectedWorkflowId) || null;
        },

        /**
         * 计算方案中的失效步骤
         * @param {Object} workflow - 方案
         * @returns {Array} 失效步骤ref列表
         */
        invalidSteps(workflow) {
            if (!workflow) return [];
            const invalid = [];
            const checkSteps = (steps) => {
                for (const step of steps) {
                    if (step.type === 'skill') {
                        const installed = this.installedSkills.find(s => s.name === step.ref);
                        if (!installed || !installed.enabled) {
                            invalid.push(step.ref);
                        }
                    } else if (step.type === 'branch') {
                        for (const branch of step.branches) {
                            checkSteps(branch.children);
                        }
                        if (step.default) checkSteps(step.default);
                    } else if (step.type === 'loop' || step.type === 'parallel') {
                        checkSteps(step.children);
                    }
                }
            };
            checkSteps(workflow.steps);
            return [...new Set(invalid)];
        },

        /**
         * 重新排序编辑步骤
         */
        reorderEditingStep(fromIndex, toIndex) {
            if (fromIndex === null || fromIndex === toIndex || !this.editingSteps) return;
            this._pushUndo();
            const step = this.editingSteps.splice(fromIndex, 1)[0];
            this.editingSteps.splice(toIndex, 0, step);
            this.markDirty();
        },

        /**
         * 添加编辑步骤
         */
        addEditingStep(skillName) {
            if (!this.editingSteps) return;
            this._pushUndo();
            this.editingSteps.push({ id: crypto.randomUUID(), type: 'skill', ref: skillName });
            this.markDirty();
        },

        /**
         * 移除编辑步骤
         */
        removeEditingStep(idx) {
            if (!this.editingSteps) return;
            this._pushUndo();
            this.editingSteps.splice(idx, 1);
            this.markDirty();
        },

        /**
         * 压入撤销栈
         */
        _pushUndo() {
            if (this.editingSteps) {
                this.undoStack.push(JSON.parse(JSON.stringify(this.editingSteps)));
                this.redoStack = [];
            }
        },

        /**
         * 撤销
         */
        undo() {
            if (this.undoStack.length === 0) return;
            this.redoStack.push(JSON.parse(JSON.stringify(this.editingSteps)));
            this.editingSteps = this.undoStack.pop();
            this.markDirty();
        },

        /**
         * 重做
         */
        redo() {
            if (this.redoStack.length === 0) return;
            this.undoStack.push(JSON.parse(JSON.stringify(this.editingSteps)));
            this.editingSteps = this.redoStack.pop();
            this.markDirty();
        },

        /**
         * 自动生成方案名
         */
        _autoName(steps) {
            const initials = steps.map(s => s.ref?.charAt(0) || 'x').join('');
            return `${initials}-${Date.now()}`;
        },

        /**
         * 从模板创建方案
         */
        async createFromTemplate(templateSteps) {
            const name = this.newWorkflowName.trim();
            if (!name) return { success: false, error: 'name empty' };
            const steps = templateSteps.map(s => typeof s === 'string'
                ? { id: (crypto.randomUUID?.() || `id-${Date.now()}-${Math.random().toString(36).slice(2)}`), type: 'skill', ref: s }
                : s);
            const result = await window.workflowsAPI.create(name, steps);
            if (result.success) {
                await this.loadWorkflows();
                this.selectWorkflow(result.workflow.id);
            }
            this.showCreateDialog = false;
            this.newWorkflowName = '';
            return result;
        },

        /**
         * 拷贝当前选中方案
         */
        async copyCurrentWorkflow() {
            const current = this.selectedWorkflow();
            if (!current) return;
            const name = this.newWorkflowName.trim();
            if (!name) return { success: false, error: 'name empty' };
            const stepsCopy = JSON.parse(JSON.stringify(current.steps));
            const result = await window.workflowsAPI.create(name, stepsCopy);
            if (result.success) {
                await this.loadWorkflows();
                this.selectWorkflow(result.workflow.id);
            }
            this.showCreateDialog = false;
            this.newWorkflowName = '';
            return result;
        },

        /**
         * 保存当前方案
         */
        async saveCurrentWorkflow() {
            const id = this.selectedWorkflowId;
            if (!id || !this.editingSteps) return;
            const result = await window.workflowsAPI.save(id, JSON.parse(JSON.stringify(this.editingSteps)));
            if (result.success) {
                this.clearDirty();
                await this.loadWorkflows();
            }
            return result;
        },

        /**
         * 确认删除方案
         */
        confirmDeleteWorkflow() {
            this.showDeleteConfirm = true;
        },

        /**
         * 执行删除方案
         */
        async deleteWorkflow() {
            const id = this.selectedWorkflowId;
            if (!id) return;
            const result = await window.workflowsAPI.delete(id);
            if (result.success) {
                if (this.runningWorkflowId === id) {
                    this.runningWorkflowId = null;
                }
                this.selectWorkflow(null);
                await this.loadWorkflows();
            }
            this.showDeleteConfirm = false;
            return result;
        },

        /**
         * 重命名当前方案
         */
        async renameCurrentWorkflow(name) {
            const id = this.selectedWorkflowId;
            if (!id) return { success: false, error: 'no selected workflow' };
            const trimmed = name.trim();
            if (trimmed.length < 1) return { success: false, error: 'name empty' };
            const result = await window.workflowsAPI.rename(id, trimmed);
            if (result.success) {
                await this.loadWorkflows();
            }
            return result;
        },

        /**
         * 运行方案
         */
        async runWorkflow() {
            const id = this.selectedWorkflowId;
            if (!id) return;
            if (this.dirty) {
                await this.saveCurrentWorkflow();
            }
            const wf = this.workflows.find(w => w.id === id);
            if (!wf) return;
            const invalid = this.invalidSteps(wf);
            if (invalid.length > 0) {
                console.warn('Cannot run workflow with invalid steps:', invalid);
                return;
            }
            try {
                const result = await window.workflowsAPI.run(id, this._rawInstalled());
                if (result && result.activeSkill) {
                    this.activeSkill = result.activeSkill;
                    this.activeSkillPrompt = result.activeSkillPrompt;
                    this.runningWorkflowId = id;
                }
                if (result?.warnings?.length > 0) {
                    console.warn('Workflow run warnings:', result.warnings);
                }
            } catch (error) {
                console.error('Failed to run workflow:', error);
            }
        },

        /**
         * 导出当前方案
         */
        async exportCurrentWorkflow() {
            const id = this.selectedWorkflowId;
            if (!id) return null;
            return await window.workflowsAPI.export(id);
        },

        /**
         * 导入方案
         */
        async importWorkflowFromJson(payload) {
            const result = await window.workflowsAPI.import(payload);
            if (result.success) {
                await this.loadWorkflows();
                this.selectWorkflow(result.workflow.id);
            }
            return result;
        },

        /**
         * 加载版本历史
         */
        async loadVersions() {
            const id = this.selectedWorkflowId;
            if (!id) return;
            this.workflowVersions = await window.workflowsAPI.versions(id);
        },

        /**
         * 回滚到指定版本
         */
        async rollbackToVersion(versionId) {
            const id = this.selectedWorkflowId;
            if (!id) return;
            const result = await window.workflowsAPI.rollback(id, versionId);
            if (result.success) {
                await this.loadWorkflows();
                this.selectWorkflow(id);
            }
            return result;
        },

        /**
         * 卸载技能前检查方案引用
         */
        async checkSkillRefsBeforeUninstall(skillName) {
            const count = await window.workflowsAPI.countSkillRefs(skillName);
            return count;
        },
    },

    persist: {
        enabled: true,
        strategies: [{ storage: localStorage }],
        paths: ['installedSkills'],
    },
});

// ==========================================================================
// Snackbar Store - 消息提示管理
// ==========================================================================

/**
 * Snackbar Store
 * 管理全局消息提示（成功、错误、信息、警告）
 */
const useSnackbarStore = defineStore("snackbarStore", {
    state: () => ({
        /** @type {boolean} 是否显示 */
        isShow: false,
        /** @type {string} 消息内容 */
        message: "",
        /** @type {string} 消息类型 */
        type: "",
    }),

    actions: {
        /**
         * 显示消息
         * @param {string} message - 消息内容
         * @param {string} type - 消息类型
         */
        showMessage(message, type = "") {
            this.isShow = true;
            this.message = message;
            this.type = type;
        },

        /** 显示错误消息 */
        showErrorMessage(message) {
            this.showMessage(message, "error");
        },
        /** 显示成功消息 */
        showSuccessMessage(message) {
            this.showMessage(message, "success");
        },
        /** 显示信息消息 */
        showInfoMessage(message) {
            this.showMessage(message, "info");
        },
        /** 显示警告消息 */
        showWarningMessage(message) {
            this.showMessage(message, "warning");
        },

        /**
         * 获取消息类型对应的图标
         * @returns {string} MDI 图标名称
         */
        getIcon() {
            const icon = {
                info: "mdi-information",
                success: "mdi-check-circle",
                error: "mdi-alert-circle",
                warning: "mdi-alert",
            };
            return icon[this.type];
        },
    },
});

// ==========================================================================
// Clipboard Store - 文件操作剪贴板状态管理
// ==========================================================================
const useClipboardStore = defineStore("clipboardStore", {
    state: () => ({
        /** @type {string[]} 源路径列表（绝对路径） */
        items: [],
        /** @type {'copy'|'cut'|null} 操作类型 */
        opType: null,
        /** @type {number} 写入时间戳 */
        createdAt: 0,
        /** @type {string[]} 剪切态视觉指示路径列表 */
        cutIndicators: [],
    }),

    getters: {
        isEmpty(state) {
            return state.items.length === 0;
        },
        hasCut(state) {
            return state.opType === 'cut';
        },
    },

    actions: {
        _clearCutIndicators() {
            this.cutIndicators = [];
        },

        setCopy(paths) {
            this._clearCutIndicators();
            this.items = [...paths];
            this.opType = 'copy';
            this.createdAt = Date.now();
        },

        setCut(paths) {
            this._clearCutIndicators();
            this.items = [...paths];
            this.opType = 'cut';
            this.createdAt = Date.now();
            this.cutIndicators = [...paths];
        },

        clear() {
            this._clearCutIndicators();
            this.items = [];
            this.opType = null;
            this.createdAt = 0;
        },

        consume() {
            if (this.items.length === 0) return null;
            return {
                items: [...this.items],
                opType: this.opType,
                createdAt: this.createdAt,
            };
        },
    },
});

// ==========================================================================
// Message Store - 消息和附件管理
// ==========================================================================

/**
 * Message Store
 * 管理聊天消息、附件上传、消息发送和推理流程
 */
const useMessageStore = defineStore("messageStore", {
    state: () => ({
        /** @type {string} 用户输入消息 */
        userMessage: "",
        /** @type {Array} 对话消息列表 */
        conversation: [],
        /** @type {string} Base64 图片数据（旧版） */
        base64: '',
        /** @type {string} 文档内容（旧版） */
        documentContent: '',
        /** @type {string} 文档类型（旧版） */
        documentType: '',
        /** @type {boolean} 是否正在生成回复 */
        generating: false,
        /** @type {Array} 附件列表 */
        attachments: [],
        /** @type {boolean} 是否正在处理文件 */
        isProcessingFiles: false,
        /** @type {number} 正在处理的文件数量 */
        processingCount: 0,
        /** @type {Map<string, AbortController>} 异步任务控制器映射 */
        activeTaskControllers: new Map()
    }),

    getters: {
        /**
         * 所有附件是否已处理完毕
         */
        allAttachmentsReady() {
            return this.attachments.length > 0 && this.attachments.every(a => a.status === 'ready' || a.status === 'error');
        },

        /**
         * 附件总编码大小
         */
        totalEncodedSize() {
            const BASE64_OVERHEAD_RATIO = 3 / 4;
            return this.attachments.reduce((sum, a) => {
                if (a.category === 'image' && a.base64Data) {
                    return sum + a.base64Data.length * BASE64_OVERHEAD_RATIO;
                }
                return sum + (a.size || 0);
            }, 0);
        }
    },

    actions: {
        /**
         * 初始化对话
         */
        init() {
            const snackbarStore = useSnackbarStore();
            if (this.conversation.length === 0) {
                snackbarStore.showWarningMessage('$vuetify.dataIterator.snackbar.addfail')
            } else {
                this.conversation = [];
                snackbarStore.showSuccessMessage('$vuetify.dataIterator.snackbar.addnew')
            }
        },

        /**
         * 开始新对话
         */
        startNew() {
            const snackbarStore = useSnackbarStore();
            const historyStore = useHistoryStore();
            if (this.generating) {
                this.generating = false;
            }
            if (this.conversation.length > 0) {
                const savedConversation = [...this.conversation];
                historyStore.init([...this.conversation]);
                this.saveSessionToDb(this.conversation);
                this.conversation = [];
                this.triggerBackgroundReview(savedConversation);
                snackbarStore.showSuccessMessage('$vuetify.dataIterator.snackbar.addnew');
            } else {
                snackbarStore.showWarningMessage('$vuetify.dataIterator.snackbar.addfail');
            }
            nextTick(() => {
                const textarea = document.querySelector('.message-input textarea');
                textarea?.focus();
            });
        },

        /**
         * 停止生成
         */
        stop() {
            this.generating = false;
            useSnackbarStore().showInfoMessage('$vuetify.dataIterator.snackbar.stopped')
        },

        /**
         * 清除所有状态
         */
        clear() {
            this.userMessage = "";
            this.images = [];
            this.documentContent = '';
            this.documentType = '';
            this.attachments = [];
            this.isProcessingFiles = false;
            this.processingCount = 0;
        },

        /**
         * 添加多个附件
         * @param {File[]} files - 文件数组
         * @returns {{accepted: number, failures: Array}}
         */
        addAttachments(files) {
            const failures = [];
            const accepted = [];
            for (const file of files) {
                if (!file || !(file instanceof File)) continue;
                const validation = FileValidator.validate(file);
                if (!validation.valid) {
                    failures.push({ file, reason: validation.reason, userMessage: this._validationMessage(validation.reason) });
                    continue;
                }
                if (this.attachments.length + accepted.length >= FileValidator.MAX_ATTACHMENT_COUNT) {
                    failures.push({ file, reason: 'attachmentLimit', userMessage: this._validationMessage('attachmentLimit') });
                    continue;
                }
                if (FileValidator.isDuplicate(file, this.attachments) || accepted.some(a => a.file.name === file.name && a.file.size === file.size)) {
                    failures.push({ file, reason: 'duplicateFile', userMessage: this._validationMessage('duplicateFile') });
                    continue;
                }
                accepted.push({ file, category: FileValidator.getCategory(file) });
            }
            accepted.forEach(({ file, category }) => this._enqueueAttachment(file, category));
            return { accepted: accepted.length, failures };
        },

        /**
         * 添加单个附件
         * @param {File} file - 文件对象
         * @returns {Object}
         */
        addAttachment(file) {
            return this.addAttachments([file]);
        },

        /**
         * 将附件加入处理队列
         * @param {File} file - 文件对象
         * @param {string} category - 文件分类
         */
        registerTask(attachmentId) {
            const controller = new AbortController();
            this.activeTaskControllers.set(attachmentId, controller);
            return controller;
        },

        cancelTask(attachmentId) {
            const controller = this.activeTaskControllers.get(attachmentId);
            if (!controller) return false;
            controller.abort();
            this.activeTaskControllers.delete(attachmentId);
            console.log(`[AsyncTask] cancelled task for attachment ${attachmentId}`);
            return true;
        },

        cleanupTask(attachmentId) {
            this.activeTaskControllers.delete(attachmentId);
        },

        _enqueueAttachment(file, category) {
            const id = crypto.randomUUID();
            const attachment = {
                id,
                file: file,
                name: file.name,
                type: file.type,
                size: file.size,
                category: category,
                thumbnail: '',
                status: 'processing',
                errorMessage: '',
                base64Data: '',
                textContent: ''
            };
            this.attachments.push(attachment);
            this.processingCount += 1;
            this.isProcessingFiles = true;

            const controller = this.registerTask(id);
            const signal = controller.signal;

            (async () => {
                try {
                    if (category === 'image') {
                        const [compressed, thumb] = await Promise.all([
                            ImageProcessor.compress(file),
                            ImageProcessor.generateThumbnail(file)
                        ]);
                        if (signal.aborted) return;
                        this._updateAttachment(id, a => {
                            a.base64Data = compressed;
                            a.thumbnail = thumb;
                        });
                    } else {
                        console.log(`[AsyncTask] started doc processing for ${file.name} (id=${id})`);
                        const result = await IpcConcurrencyLimiter.execute(() => DocProcessor.extractText(file, signal));
                        if (signal.aborted) return;
                        this._updateAttachment(id, a => {
                            a.textContent = result.text;
                            if (result.error) a.errorMessage = result.error;
                        });
                    }
                    if (signal.aborted) return;
                    this._updateAttachment(id, a => {
                        a.status = 'ready';
                    });
                    console.log(`[AsyncTask] attachment ${id} ready`);
                } catch (e) {
                    if (signal.aborted) return;
                    this._updateAttachment(id, a => {
                        a.status = 'error';
                        a.errorMessage = e.message || 'Processing failed';
                    });
                    console.log(`[AsyncTask] attachment ${id} error: ${e.message}`);
                } finally {
                    if (!signal.aborted) {
                        this.processingCount = Math.max(0, this.processingCount - 1);
                        this.isProcessingFiles = this.processingCount > 0;
                    }
                    this.cleanupTask(id);
                }
            })();
        },

        /**
         * 更新附件属性
         * @param {string} id - 附件 ID
         * @param {Function} mutator - 修改函数
         */
        _updateAttachment(id, mutator) {
            const idx = this.attachments.findIndex(a => a.id === id);
            if (idx < 0) return;
            const next = { ...this.attachments[idx] };
            mutator(next);
            this.attachments.splice(idx, 1, next);
        },

        /**
         * 获取验证失败消息
         * @param {string} reason - 失败原因
         * @returns {string} i18n key
         */
        _validationMessage(reason) {
            const map = {
                'security_blocked': '$vuetify.dataIterator.snackbar.securityBlocked',
                'file_too_large': '$vuetify.dataIterator.snackbar.fileTooLarge',
                'unsupported_type': '$vuetify.dataIterator.snackbar.unsupportedType',
                'attachmentLimit': '$vuetify.dataIterator.snackbar.attachmentLimit',
                'duplicateFile': '$vuetify.dataIterator.snackbar.duplicateFile'
            };
            return map[reason] || reason;
        },

        /**
         * 移除附件
         * @param {string} id - 附件 ID
         */
        removeAttachment(id) {
            const target = this.attachments.find(a => a.id === id);
            if (target && target.status === 'processing') {
                this.cancelTask(id);
                this.processingCount = Math.max(0, this.processingCount - 1);
                this.isProcessingFiles = this.processingCount > 0;
            }
            this.attachments = this.attachments.filter(a => a.id !== id);
        },

        /**
         * 清除所有附件
         */
        clearAttachments() {
            for (const [id, controller] of this.activeTaskControllers) {
                controller.abort();
            }
            this.activeTaskControllers.clear();
            this.attachments = [];
            this.isProcessingFiles = false;
            this.processingCount = 0;
            this.images = [];
        },

        /**
         * 获取附件图标
         * @param {Object} attachment - 附件对象
         * @returns {string} MDI 图标名称
         */
        getAttachmentIcon(attachment) {
            if (attachment.category === 'image') return 'mdi-image';
            return ATTACHMENT_ICON_MAP[attachment.type] || 'mdi-file-document';
        },

        /**
         * 构建多模态消息内容
         * @param {string} text - 文本内容
         * @returns {Array|string} 消息内容
         */
        buildMultimodalContent(text) {
            const readyAttachments = this.attachments.filter(a => a.status === 'ready');
            return MultimodalAdapter.buildContent(readyAttachments, text, useChatbotStore().provider);
        },

        /**
         * 处理键盘事件
         * @param {KeyboardEvent} e - 键盘事件
         */
        handleKeydown(e) {
            if (e.key === "Enter" && e.shiftKey) {
                // Shift+Enter 换行，不做处理
            } else if (e.key === "Enter") {
                e.preventDefault();
                this.sendMessage();
            }
        },

        /**
         * 重新发送最后一条消息
         */
        resendMessage() {
            let index = this.conversation.length - 1;
            while (index >= 0 && this.conversation[index].role !== "user") {
                index--;
            }
            if (index >= 0) {
                this.conversation.splice(index + 1);
                this.startInference();
            }
        },

        /**
         * 从指定索引重新生成
         * @param {number} index - 消息索引
         */
        regenerateFromIndex(index) {
            if (index < 0 || index >= this.conversation.length || this.conversation.length === 0) {
                return;
            }
            if (this.conversation[index].role !== 'assistant') {
                return;
            }
            if (this.generating) {
                this.generating = false;
            }
            const removedCount = this.conversation.length - index;
            this.conversation.splice(index);
            console.log(`[regenerateFromIndex] index=${index}, removedCount=${removedCount}`);
            const hasUserMessage = this.conversation.some(msg => msg.role === 'user');
            if (!hasUserMessage) {
                useSnackbarStore().showWarningMessage('$vuetify.dataIterator.snackbar.regenerateNoUser');
                return;
            }
            this.startInference();
        },

        /**
         * 编辑重发：对指定 user 消息执行编辑后回退后续消息并重新发送
         * @param {number} index - 目标 user 消息在 conversation 中的索引
         * @param {string} content - 编辑后的文本内容
         */
        editAndResend: async function (index, content) {
            if (index < 0 || index >= this.conversation.length) {
                return;
            }
            if (this.conversation[index].role !== 'user') {
                return;
            }
            if (this.generating) {
                useSnackbarStore().showWarningMessage('正在生成中，请稍后');
                return;
            }
            const trimmed = typeof content === 'string' ? content.trim() : '';
            if (!trimmed) {
                useSnackbarStore().showWarningMessage('消息内容不能为空');
                return;
            }
            if (trimmed.startsWith('/')) {
                this.conversation.splice(index + 1);
                this.conversation[index].content = trimmed;
                const handled = await this.handleSlashCommand(trimmed);
                if (handled) {
                    return;
                }
            }
            const removedCount = this.conversation.length - (index + 1);
            this.conversation.splice(index + 1);
            this.conversation[index].content = trimmed;
            console.log(`[editAndResend] index=${index}, removedCount=${removedCount}`);
            this.startInference();
        },

        /**
         * 发送消息
         */
        sendMessage() {
            const hasAttachments = this.attachments.length > 0;
            const hasText = !!this.userMessage;
            const hasLegacyFile = !!this.base64 || !!this.documentContent;

            if (!hasText && !hasAttachments && !hasLegacyFile) return;

            if (this.userMessage && this.userMessage.startsWith('/')) {
                const handled = this.handleSlashCommand(this.userMessage.trim());
                if (handled) {
                    this.userMessage = '';
                    return;
                }
            }

            if (this.attachments.some(a => a.status === 'processing')) {
                useSnackbarStore().showWarningMessage('$vuetify.dataIterator.snackbar.filesProcessing');
                return;
            }

            if (hasAttachments && this.totalEncodedSize > 20 * 1024 * 1024) {
                useSnackbarStore().showWarningMessage('$vuetify.dataIterator.snackbar.totalSizeExceeded');
                return;
            }

            let content;
            if (hasAttachments) {
                content = this.buildMultimodalContent(this.userMessage);
            } else if (hasLegacyFile) {
                const imageBase64 = this.base64;
                const docContent = this.documentContent;
                let textContent = this.userMessage;
                if (docContent) {
                    const typeMap = {
                        'doc': 'Word', 'docx': 'Word',
                        'ppt': 'PowerPoint', 'pptx': 'PowerPoint',
                        'xls': 'Excel', 'xlsx': 'Excel',
                        'txt': 'Text', 'pdf': 'PDF',
                        'md': 'Markdown', 'csv': 'CSV'
                    };
                    const docType = typeMap[this.documentType] || 'Document';
                    textContent = `[${docType} Document Content]\n\n${docContent}\n\n${this.userMessage}`;
                }
                content = imageBase64
                    ? [
                        { type: "image_url", image_url: { url: imageBase64 } },
                        { type: "text", text: textContent }
                    ] : textContent;
            } else {
                content = this.userMessage;
            }

            this.conversation.push({ role: "user", content });

            if (this.conversation.length == 1) {
                useHistoryStore().init(this.conversation)
            }

            if (hasAttachments) {
                this.clearAttachments();
            } else {
                this.base64 = '';
                this.documentContent = '';
                this.documentType = '';
                this.images = [];
            }
            this.userMessage = '';
            this.startInference();
        },

        /**
         * 开始推理
         */
        startInference: async function () {
            this.clear();
            await createCompletion(this.conversation);
            await this.postToolCall()
        },

        /**
         * 处理工具调用后的逻辑
         */
        postToolCall: async function () {
            const last = this.conversation.at(-1)
            if (!last || !last.tool_calls) {
                return
            }
            if (last.tool_calls.length == 0) {
                delete last.tool_calls
                return
            }
            if (Object.keys(last.tool_calls[0]).length === 0) {
                delete last.tool_calls
                return
            } else {
                let tool_called = false
                console.log(last.tool_calls)

                const callNextTool = async (toolCalls, index) => {
                    if (index >= toolCalls.length) {
                        return;
                    }

                    const tool_call = toolCalls[index];

                    try {
                        const result = await useMcpStore().callTool(
                            tool_call.function.name,
                            tool_call.function.arguments
                        );

                        console.log(result)

                        if (result.content) {
                            this.contentConvert(result.content, tool_call.id).forEach(item => {
                                this.conversation.push(item);
                            });
                            tool_called = true;
                        }

                        await callNextTool(toolCalls, index + 1);
                    } catch (error) {
                        const result = useMcpStore().packReturn(`Error calling tool: ${error}`)
                        this.conversation.push({
                            role: "tool",
                            content: result.content,
                            tool_call_id: tool_call.id
                        });
                        tool_called = true;
                    }
                };

                await callNextTool(last.tool_calls, 0);

                if (tool_called) {
                    this.startInference()
                }
            }
        },

        /**
         * 转换 MCP 工具返回内容为对话消息
         * @param {Array} content - MCP 返回内容
         * @param {string} toolCallId - 工具调用 ID
         * @returns {Array} 对话消息数组
         */
        contentConvert: function (content, toolCallId) {
            const mcpStore = useMcpStore();
            const msg = content.map(item => mcpStore.convertItem(item));
            console.log(msg)
            if (msg.find(item => item.type === 'image_url')) {
                return [{
                    role: "tool",
                    content: mcpStore.packReturn('Image provided in next user message').content,
                    tool_call_id: toolCallId
                }, {
                    role: "user",
                    content: msg,
                }]
            } else {
                return [{
                    role: "tool",
                    content: msg.map(item => item.text).join('\n'),
                    tool_call_id: toolCallId
                }]
            }
        },

        handleSlashCommand: async function (input) {
            const selfEvolutionAPI = window.selfEvolutionAPI;
            if (!selfEvolutionAPI) return false;

            const parts = input.trim().split(/\s+/);
            const cmd = parts[0];

            if (cmd === '/memory') {
                const sub = parts[1];

                if (!sub) {
                    try {
                        const data = await selfEvolutionAPI.memoryRead();
                        const textParts = [];
                        if (data.memoryText) textParts.push(data.memoryText);
                        if (data.userText) textParts.push(data.userText);
                        const text = textParts.length > 0 ? textParts.join('\n\n') : 'No memory entries yet.';
                        this.conversation.push({ role: 'user', content: input });
                        this.conversation.push({ role: 'assistant', content: text });
                    } catch (e) {
                        useSnackbarStore().showErrorMessage(`Memory read failed: ${e.message}`);
                    }
                    return true;
                }

                if (sub === 'list') {
                    try {
                        const target = parts[2] || undefined;
                        const entries = await selfEvolutionAPI.memoryList(target);
                        if (entries && entries.length > 0) {
                            const text = entries.map(e => `[${e.id}] [${e.target}] ${e.content}`).join('\n');
                            this.conversation.push({ role: 'user', content: input });
                            this.conversation.push({ role: 'assistant', content: text });
                        } else {
                            this.conversation.push({ role: 'user', content: input });
                            this.conversation.push({ role: 'assistant', content: 'No memory entries found.' });
                        }
                    } catch (e) {
                        useSnackbarStore().showErrorMessage(`Memory list failed: ${e.message}`);
                    }
                    return true;
                }

                if (sub === 'search') {
                    const query = parts.slice(2).join(' ');
                    if (!query) {
                        this.conversation.push({ role: 'user', content: input });
                        this.conversation.push({ role: 'assistant', content: 'Usage: /memory search <query>' });
                        return true;
                    }
                    try {
                        const results = await selfEvolutionAPI.memorySearch(query, 5);
                        if (results && results.length > 0) {
                            const text = results.map(r => `[${r.id}] [${r.target}] ${r.content}`).join('\n---\n');
                            this.conversation.push({ role: 'user', content: input });
                            this.conversation.push({ role: 'assistant', content: text });
                        } else {
                            this.conversation.push({ role: 'user', content: input });
                            this.conversation.push({ role: 'assistant', content: `No results for "${query}".` });
                        }
                    } catch (e) {
                        useSnackbarStore().showErrorMessage(`Memory search failed: ${e.message}`);
                    }
                    return true;
                }

                if (sub === 'add') {
                    const content = parts.slice(2).join(' ');
                    if (!content) {
                        this.conversation.push({ role: 'user', content: input });
                        this.conversation.push({ role: 'assistant', content: 'Usage: /memory add <content>' });
                        return true;
                    }
                    try {
                        const result = await selfEvolutionAPI.memoryWrite({
                            action: 'add', target: 'memory', content
                        });
                        const text = result.success
                            ? `Added to memory. Usage: ${result.usage || 'ok'}`
                            : `Error: ${result.error}`;
                        this.conversation.push({ role: 'user', content: input });
                        this.conversation.push({ role: 'assistant', content: text });
                        if (result.success) {
                            useAgentStore().loadMemoryForPrompt();
                            useSnackbarStore().showInfoMessage('Memory entry added');
                        }
                    } catch (e) {
                        useSnackbarStore().showErrorMessage(`Memory add failed: ${e.message}`);
                    }
                    return true;
                }

                if (sub === 'remove') {
                    const oldText = parts.slice(2).join(' ');
                    if (!oldText) {
                        this.conversation.push({ role: 'user', content: input });
                        this.conversation.push({ role: 'assistant', content: 'Usage: /memory remove <text to match>' });
                        return true;
                    }
                    try {
                        const result = await selfEvolutionAPI.memoryWrite({
                            action: 'remove', target: 'memory', old_text: oldText
                        });
                        const text = result.success
                            ? 'Memory entry removed.'
                            : `Error: ${result.error}`;
                        this.conversation.push({ role: 'user', content: input });
                        this.conversation.push({ role: 'assistant', content: text });
                        if (result.success) {
                            useAgentStore().loadMemoryForPrompt();
                            useSnackbarStore().showInfoMessage('Memory entry removed');
                        }
                    } catch (e) {
                        useSnackbarStore().showErrorMessage(`Memory remove failed: ${e.message}`);
                    }
                    return true;
                }

                if (sub === 'pending') {
                    try {
                        const pending = await selfEvolutionAPI.pendingList('pending');
                        if (pending && pending.length > 0) {
                            const text = pending.map(p => {
                                const payload = JSON.parse(p.payload);
                                return `[${p.id}] [${p.type}] [${p.action}] ${p.type === 'memory' ? payload.content || payload.old_text || '' : payload.name || ''} (from: ${p.source}, ${p.created_at})`;
                            }).join('\n---\n');
                            this.conversation.push({ role: 'user', content: input });
                            this.conversation.push({ role: 'assistant', content: text });
                        } else {
                            this.conversation.push({ role: 'user', content: input });
                            this.conversation.push({ role: 'assistant', content: 'No pending writes.' });
                        }
                    } catch (e) {
                        useSnackbarStore().showErrorMessage(`Pending list failed: ${e.message}`);
                    }
                    return true;
                }

                if (sub === 'approve') {
                    const id = parseInt(parts[2]);
                    if (!id) {
                        this.conversation.push({ role: 'user', content: input });
                        this.conversation.push({ role: 'assistant', content: 'Usage: /memory approve <id>' });
                        return true;
                    }
                    try {
                        const result = await selfEvolutionAPI.pendingApprove(id);
                        const text = result.success
                            ? `Pending write ${id} approved and applied.`
                            : `Error: ${result.error}`;
                        this.conversation.push({ role: 'user', content: input });
                        this.conversation.push({ role: 'assistant', content: text });
                        if (result.success) {
                            useAgentStore().loadMemoryForPrompt();
                            useSnackbarStore().showInfoMessage(`Pending write ${id} approved`);
                        }
                    } catch (e) {
                        useSnackbarStore().showErrorMessage(`Approve failed: ${e.message}`);
                    }
                    return true;
                }

                if (sub === 'reject') {
                    const id = parseInt(parts[2]);
                    if (!id) {
                        this.conversation.push({ role: 'user', content: input });
                        this.conversation.push({ role: 'assistant', content: 'Usage: /memory reject <id>' });
                        return true;
                    }
                    try {
                        const result = await selfEvolutionAPI.pendingReject(id);
                        const text = result.success
                            ? `Pending write ${id} rejected.`
                            : `Error: ${result.error}`;
                        this.conversation.push({ role: 'user', content: input });
                        this.conversation.push({ role: 'assistant', content: text });
                        if (result.success) {
                            useSnackbarStore().showInfoMessage(`Pending write ${id} rejected`);
                        }
                    } catch (e) {
                        useSnackbarStore().showErrorMessage(`Reject failed: ${e.message}`);
                    }
                    return true;
                }

                this.conversation.push({ role: 'user', content: input });
                this.conversation.push({ role: 'assistant', content: 'Unknown /memory subcommand. Available: /memory, /memory list [target], /memory search <query>, /memory add <content>, /memory remove <text>, /memory pending, /memory approve <id>, /memory reject <id>' });
                return true;
            }

            if (cmd === '/learn') {
                const description = parts.slice(1).join(' ');
                if (!description) {
                    this.conversation.push({ role: 'user', content: input });
                    this.conversation.push({ role: 'assistant', content: 'Usage: /learn <描述> — 从当前对话提取经验并创建技能。例如: /learn Vue组件调试流程' });
                    return true;
                }
                const learnPrompt = `请根据当前对话内容，创建一个名为"${description}"的技能。分析对话中的关键步骤、方法和最佳实践，生成一个可复用的技能清单。\n\n请使用 skill_manage 工具的 create 动作来创建此技能，包含：\n1. name: 基于描述的英文标识符\n2. systemPrompt: 提炼出的专业知识和操作流程\n3. triggers: 能触发此技能的关键词\n4. tags: 相关标签`;
                this.userMessage = learnPrompt;
                return false;
            }

            if (cmd === '/skills') {
                const sub = parts[1];
                if (!sub || sub === 'list') {
                    try {
                        const result = await selfEvolutionAPI.skillListAgent();
                        const skills = result.skills || [];
                        if (skills.length === 0) {
                            this.conversation.push({ role: 'user', content: input });
                            this.conversation.push({ role: 'assistant', content: 'No agent-created skills yet. Use /learn <描述> to create one.' });
                        } else {
                            const text = skills.map(s =>
                                `[${s.name}] v${s.version} — ${s.description?.zh || ''}\n  Triggers: ${s.triggers?.map(t => t.value).join(', ') || 'none'}\n  Prompt: ${s.systemPrompt.substring(0, 100)}...`
                            ).join('\n---\n');
                            this.conversation.push({ role: 'user', content: input });
                            this.conversation.push({ role: 'assistant', content: text });
                        }
                    } catch (e) {
                        useSnackbarStore().showErrorMessage(`Skills list failed: ${e.message}`);
                    }
                    return true;
                }
                this.conversation.push({ role: 'user', content: input });
                this.conversation.push({ role: 'assistant', content: 'Unknown /skills subcommand. Available: /skills list' });
                return true;
            }

            return false;
        },

        saveSessionToDb: async function (conversation) {
            try {
                const selfEvolutionAPI = window.selfEvolutionAPI;
                if (!selfEvolutionAPI) return;
                const chatbotStore = useChatbotStore();
                const sessionId = new Date().toLocaleString('zh-CN', { hour12: false }).replace(/\//g, '-');
                const messages = conversation.map(msg => ({
                    role: msg.role,
                    content: typeof msg.content === 'string' ? msg.content : JSON.stringify(msg.content),
                    reasoning_content: msg.reasoning_content || null,
                    tool_calls: msg.tool_calls || null,
                    tool_call_id: msg.tool_call_id || null
                }));
                await selfEvolutionAPI.sessionSave(sessionId, messages, chatbotStore.model, chatbotStore.provider);
            } catch (e) {
                console.warn('Failed to save session to SQLite:', e);
            }
        },

        triggerBackgroundReview: async function (conversation) {
            const selfEvolutionAPI = window.selfEvolutionAPI;
            if (!selfEvolutionAPI) return;

            const userMessages = conversation.filter(m => m.role === 'user' && typeof m.content === 'string');
            const assistantMessages = conversation.filter(m => m.role === 'assistant' && typeof m.content === 'string');
            if (userMessages.length < 2 || assistantMessages.length < 1) return;

            try {
                const chatbotStore = useChatbotStore();
                if (!chatbotStore.apiKey) return;

                const reviewPrompt = `你是一个对话审查专家。请分析以下对话，提取值得长期记住的信息。

请以 JSON 格式输出，包含以下字段：
- "memory_writes": 数组，每个元素是 {"target": "memory"或"user", "content": "要保存的内容"}
- "skill_suggestion": 对象或null，如果发现可复用的工作流程，包含 {"name": "技能名", "systemPrompt": "技能提示词", "triggers": [{"type": "keyword", "value": "关键词1|关键词2", "priority": 5}]}

规则：
1. memory_writes 只提取真正有价值的事实、偏好、经验教训
2. target="user" 用于用户偏好/画像信息，target="memory" 用于环境事实/经验教训
3. 每条内容要简洁（不超过200字），避免冗余
4. skill_suggestion 只在发现明确的可复用流程时才创建
5. 如果没有值得记住的内容，返回空数组

对话内容：
${conversation.map(m => `[${m.role}]: ${typeof m.content === 'string' ? m.content.substring(0, 500) : ''}`).join('\n')}

请输出 JSON：`;

                const url = chatbotStore.url + (chatbotStore.path || '');
                const headers = { 'Content-Type': 'application/json' };
                if (chatbotStore.authHeaderName && chatbotStore.apiKey) {
                    headers[chatbotStore.authHeaderName] = `${chatbotStore.authPrefix || 'Bearer'} ${chatbotStore.apiKey}`;
                }

                const body = {
                    model: chatbotStore.model,
                    messages: [{ role: 'system', content: reviewPrompt }],
                    max_tokens: 1024,
                    temperature: 0.3,
                    stream: false,
                };

                const response = await fetch(url, {
                    method: 'POST',
                    headers,
                    body: JSON.stringify(body),
                });

                if (!response.ok) return;

                const data = await response.json();
                const content = data.choices?.[0]?.message?.content;
                if (!content) return;

                let parsed;
                try {
                    const jsonMatch = content.match(/\{[\s\S]*\}/);
                    if (!jsonMatch) return;
                    parsed = JSON.parse(jsonMatch[0]);
                } catch {
                    return;
                }

                const snackbarStore = useSnackbarStore();
                let writeCount = 0;
                const writeApproval = localStorage.getItem('write_approval') === 'true';

                if (Array.isArray(parsed.memory_writes)) {
                    for (const write of parsed.memory_writes) {
                        if (!write.content || !write.target) continue;
                        try {
                            if (writeApproval) {
                                await selfEvolutionAPI.pendingAdd('memory', 'add', {
                                    action: 'add',
                                    target: write.target,
                                    content: write.content,
                                }, 'review');
                                writeCount++;
                            } else {
                                const result = await selfEvolutionAPI.memoryWrite({
                                    action: 'add',
                                    target: write.target,
                                    content: write.content,
                                });
                                if (result.success && result.error !== 'no duplicate added') {
                                    writeCount++;
                                }
                            }
                        } catch {}
                    }
                }

                if (parsed.skill_suggestion && parsed.skill_suggestion.name && parsed.skill_suggestion.systemPrompt) {
                    try {
                        if (writeApproval) {
                            await selfEvolutionAPI.pendingAdd('skill', 'create', {
                                action: 'create',
                                manifest: {
                                    name: parsed.skill_suggestion.name,
                                    systemPrompt: parsed.skill_suggestion.systemPrompt,
                                    triggers: parsed.skill_suggestion.triggers || [],
                                    tags: [parsed.skill_suggestion.name],
                                },
                            }, 'review');
                            writeCount++;
                        } else {
                            await selfEvolutionAPI.skillCreate({
                                name: parsed.skill_suggestion.name,
                                systemPrompt: parsed.skill_suggestion.systemPrompt,
                                triggers: parsed.skill_suggestion.triggers || [],
                                tags: [parsed.skill_suggestion.name],
                            });
                            writeCount++;
                        }
                    } catch {}
                }

                if (writeCount > 0) {
                    const agentStore = useAgentStore();
                    agentStore.loadMemoryForPrompt();
                    if (writeApproval) {
                        snackbarStore.showInfoMessage(`Background review: ${writeCount} item(s) pending approval. Use /memory pending to review.`);
                    } else {
                        snackbarStore.showInfoMessage(`Background review: ${writeCount} item(s) learned`);
                    }
                }
            } catch (e) {
                console.warn('Background review failed:', e);
            }
        }
    }
});

// ==========================================================================
// History Store - 对话历史管理
// ==========================================================================

/**
 * History Store
 * 管理对话历史的存储、选择和导出
 */
const useHistoryStore = defineStore("historyStore", {
    state: () => ({
        /** @type {Array} 对话历史列表 */
        conversation: [],
    }),

    persist: {
        enabled: true,
        strategies: [{ storage: localStorage }],
    },

    getters: {
        /**
         * 获取当前日期字符串
         * @returns {string}
         */
        getDate: () => {
            const date = new Date().toLocaleString('zh', { timeZoneName: 'short', hour12: false })
            return date
        },
    },

    actions: {
        /** 重置状态 */
        resetState() {
            this.$reset();
        },

        /**
         * 按索引删除历史记录
         * @param {number} index - 索引
         */
        deleteById(index) {
            this.conversation.splice(index, 1);
        },

        /**
         * 初始化历史记录
         * @param {Array} conversation - 对话数组
         */
        init(conversation) {
            this.conversation.unshift({
                id: this.getDate,
                history: conversation
            });
        },

        /**
         * 替换指定历史记录
         * @param {number} id - 索引
         */
        replace(id) {
            this.deleteById(id)
            const messageStore = useMessageStore();
            this.init(messageStore.conversation)
        },

        asyncReplace: async (id) => {
            await nextTick();
            const historyStore = useHistoryStore();
            historyStore.replace(id)
        },

        select(id) {
            if (id < 0 || id >= this.conversation.length) return
            const messageStore = useMessageStore();
            const settingStore = useSettingStore();
            if (messageStore.generating) messageStore.generating = false
            const currentConversation = JSON.parse(JSON.stringify(messageStore.conversation))
            const selectedHistory = JSON.parse(JSON.stringify(this.conversation[id].history))
            if (currentConversation.length === 0) {
                messageStore.conversation = selectedHistory
                this.conversation.splice(id, 1)
            } else {
                this.conversation.unshift({
                    id: this.getDate,
                    history: currentConversation
                })
                messageStore.conversation = selectedHistory
                this.conversation.splice(id + 1, 1)
            }
            settingStore.configHistory = false
        },

        /**
         * 获取历史记录颜色
         * @param {number} id - 索引
         * @returns {string} 颜色名称
         */
        getColor(id) {
            const targetElement = this.conversation[id]?.history.find(element => element.role === "assistant");
            if (targetElement) {
                return "primary"
            } else {
                return "grey"
            }
        },

        /**
         * 按 ID 下载历史记录
         * @param {number} id - 索引
         */
        downloadById(id) {
            const name = this.conversation[id].id.replace(/[/: ]/g, '-');
            this.download(this.conversation[id].history, `history-${name}.json`);
        },

        /** 下载所有历史记录 */
        downloadHistory() {
            this.download(this.conversation, 'history.json')
        },

        /**
         * 下载 JSON 文件
         * @param {Object} json - JSON 数据
         * @param {string} filename - 文件名
         */
        download(json, filename) {
            const blob = new Blob([JSON.stringify(json, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = filename;
            a.click();
            URL.revokeObjectURL(url);
        }
    }
});

// ==========================================================================
// Default Choice Store - 默认选项管理
// ==========================================================================

/**
 * Default Choice Store
 * 管理 Provider 配置中的默认选项列表
 */
const useDefaultChoiceStore = defineStore("defaultChoiceStore", {
    state: () => ({
        /** @type {Array} 默认 URL 列表 */
        url: [],
        /** @type {Array} 默认路径列表 */
        path: [
            "/chat/completions",
            "/v1/chat/completions",
        ],
        /** @type {Array} 默认模型列表 */
        model: [
            "Qwen/Qwen3-32B",
            "Qwen/Qwen3-Coder-480B-A35B-Instruct-Turbo",
        ],
        /** @type {Array} 认证前缀列表 */
        authPrefix: [],
        /** @type {Array} 最大令牌前缀类型 */
        max_tokens_type: ["max_tokens", "max_completion_tokens", "max_new_tokens"],
        /** @type {Array} 推理努力程度选项 */
        reasoning_efforts: ['false', 'none', 'low', 'medium', 'high']
    }),

    persist: {
        enabled: true,
        strategies: [{ storage: localStorage }],
    },

    actions: {
        /** 重置状态 */
        resetState() {
            this.$reset();
        },

        /**
         * 从 JSON 更新 Store
         * @param {Object} json - JSON 数据
         */
        updateStoreFromJSON(json) {
            this.$reset();
            this.$state = json;
        }
    },
});

// ==========================================================================
// Chatbot Store - Provider 实例管理
// ==========================================================================

/**
 * Chatbot Store
 * 管理多个 Provider 实例的增删改查和切换
 */
const useChatbotStore = defineStore("chatbotStore", {
    state: () => ({
        /** @type {Array} Provider 实例列表 */
        providers: [],
        /** @type {string} 当前活动 Provider ID */
        activeProviderId: '',
        /** @type {string} 当前 Provider 类型 */
        provider: "openai-compatible",
        /** @type {string} API Key */
        apiKey: "",
        /** @type {string} API URL */
        url: "https://api2.aiql.com",
        /** @type {string} API 路径 */
        path: "/chat/completions",
        /** @type {string} 模型名称 */
        model: "Qwen/Qwen3-32B",
        /** @type {string} 认证前缀 */
        authPrefix: "Bearer",
        /** @type {string} 认证头名称 */
        authHeaderName: "Authorization",
        /** @type {string} 内容类型 */
        contentType: "application/json",
        /** @type {string} 最大令牌前缀类型 */
        max_tokens_type: "max_tokens",
        /** @type {string} 最大令牌值 */
        max_tokens_value: "",
        /** @type {string} 温度参数 */
        temperature: "",
        /** @type {string} Top P 参数 */
        top_p: "",
        /** @type {string} HTTP 方法 */
        method: "POST",
        /** @type {boolean} 是否流式输出 */
        stream: true,
        /** @type {boolean} 是否启用思考 */
        thinking: true,
        /** @type {string|null} 推理努力程度 */
        reasoning_effort: null,
        /** @type {boolean} 是否启用 MCP */
        mcp: true,
        /** @type {number|null} 随机种子 */
        seed: null,
        /** @type {number|null} 频率惩罚 */
        frequency_penalty: null,
        /** @type {boolean} 是否屏蔽敏感信息 */
        mask_sensitive_info: false,
        /** @type {string} 用户身份标识，非空时作为请求头 "userId" 的值发送 */
        userId: ''
    }),

    persist: {
        enabled: true,
        strategies: [{ storage: localStorage }],
    },

    getters: {
        /**
         * 获取当前活动的 Provider 实例
         */
        activeProvider(state) {
            return state.providers.find(p => p.id === state.activeProviderId);
        },

        /**
         * 获取指定角色的第一个 Provider 实例
         * @param {string} role - 模型角色标识
         * @returns {Object|null}
         */
        getProviderByRole: (state) => (role) => {
            return state.providers.find(p => p.modelRole === role) || null;
        },

        /**
         * 获取当前主模型实例
         * @returns {Object|null}
         */
        getPrimaryProvider(state) {
            return state.providers.find(p => p.modelRole === 'primary') || null;
        },
    },

    actions: {
        /**
         * 将实例字段应用到 Store
         * @param {Object} instance - Provider 实例
         */
        _applyInstanceToStore(instance) {
            applyInstanceToStore(this, instance);
        },

        /**
         * 切换 Provider
         * @param {string} id - Provider ID
         */
        switchProvider(id) {
            const instance = this.providers.find(p => p.id === id);
            if (!instance) return;
            this.activeProviderId = id;
            this._applyInstanceToStore(instance);
        },

        /**
         * 更新当前活动 Provider 的模型名称
         * @param {string} model - 新的模型标识
         */
        updateActiveModel(model) {
            if (!this.activeProvider) {
                console.warn('updateActiveModel: no activeProvider, ignoring.');
                return;
            }
            this.activeProvider.model = model;
            this.model = model;
        },

        /**
         * 添加 Provider 实例
         * @param {Object} instance - Provider 实例
         * @returns {string} 新实例 ID
         * @throws {Error} 超过最大数量限制
         */
        addProvider(instance) {
            if (this.providers.length >= 20) {
                throw new Error('已达到最大实例数量限制（20）');
            }
            if (instance.modelRole === 'primary') {
                this.ensurePrimaryUnique(instance.id);
            }
            this.providers.push(instance);
            this.switchProvider(instance.id);
            return instance.id;
        },

        /**
         * 更新 Provider 实例
         * @param {string} id - Provider ID
         * @param {Object} updated - 更新的字段
         */
        updateProvider(id, updated) {
            const idx = this.providers.findIndex(p => p.id === id);
            if (idx === -1) return;
            this.providers[idx] = { ...this.providers[idx], ...updated };
            if (updated.modelRole === 'primary') {
                this.ensurePrimaryUnique(id);
            }
            if (id === this.activeProviderId) {
                this._applyInstanceToStore(this.providers[idx]);
            }
        },

        /**
         * 校验并处理主模型唯一性
         * 当设置新主模型时，自动将原主模型变更为 unassigned
         * @param {string} newPrimaryId - 新主模型的实例 ID
         * @returns {string|null} 被替换的原主模型名称，或 null
         */
        ensurePrimaryUnique(newPrimaryId) {
            const current = this.providers.find(p => p.modelRole === 'primary' && p.id !== newPrimaryId);
            if (!current) return null;
            const replacedName = current.name;
            current.modelRole = 'unassigned';
            return replacedName;
        },

        /**
         * 删除 Provider 实例
         * @param {string} id - Provider ID
         * @throws {Error} 至少需要保留一个实例
         */
        removeProvider(id) {
            if (this.providers.length <= 1) {
                throw new Error('至少需要保留一个 Provider 实例');
            }
            const idx = this.providers.findIndex(p => p.id === id);
            if (idx === -1) return;
            const wasActive = id === this.activeProviderId;
            this.providers.splice(idx, 1);
            if (wasActive) {
                const newIdx = Math.min(idx, this.providers.length - 1);
                this.switchProvider(this.providers[newIdx].id);
            }
        },

        /** 重置状态 */
        resetState() {
            this.$reset();
            useDefaultChoiceStore().resetState()
        },

        /**
         * 从 JSON 更新 Store
         * @param {Object} json - JSON 数据
         */
        updateStoreFromJSON(json) {
            this.$reset();
            this.$state = json;
        }
    },
});


