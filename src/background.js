/**
 * SNS Blacklist - 背景脚本
 */

// 大量中文注释已添加于此文件，目的是提高代码可读性。
// 请注意：仅添加注释，不修改任何运行逻辑或外部行为。

// ==================== StorageManager (内联) ====================
// StorageManager 负责与 chrome.storage.local 交互，
// 管理本地黑名单/白名单、远程黑名单 URL 列表以及设置。
// 所有方法均为异步，返回 Promise，便于在后台脚本中统一调用。

const StorageManager = {
  KEYS: {
    BLACKLIST: 'sns_blacklist',
    WHITELIST: 'sns_whitelist',
    REMOTE_URLS: 'remote_blacklist_urls',
    SETTINGS: 'settings'
  },

  _remoteLoadedBlacklist: {
    youtube: [],
    twitter: []
  },

  async init() {
    // 初始化：确保 storage 中存在所需的键，若不存在则写入默认值。
    // 这样可以保证之后读取时不需要处理 undefined 的情况。
    const data = await chrome.storage.local.get([
      this.KEYS.BLACKLIST,
      this.KEYS.WHITELIST,
      this.KEYS.REMOTE_URLS,
      this.KEYS.SETTINGS
    ]);

    // 初始黑名单/白名单结构（仅保留 YouTube 和 Twitter）
    if (!data[this.KEYS.BLACKLIST]) {
      await chrome.storage.local.set({ [this.KEYS.BLACKLIST]: { youtube: [], twitter: [] } });
    }
    if (!data[this.KEYS.WHITELIST]) {
      await chrome.storage.local.set({ [this.KEYS.WHITELIST]: { youtube: [], twitter: [] } });
    }

    // 远程黑名单 URL 列表，默认为空数组
    if (!data[this.KEYS.REMOTE_URLS]) {
      await chrome.storage.local.set({ [this.KEYS.REMOTE_URLS]: [] });
    }

    // 设置项（当前仅 language），默认为英文
    if (!data[this.KEYS.SETTINGS]) {
      await chrome.storage.local.set({ [this.KEYS.SETTINGS]: { language: 'en' } });
    }
  },

  async getBlacklist() {
    // 从 storage 获取本地黑名单（按站点组织）。
    const data = await chrome.storage.local.get(this.KEYS.BLACKLIST);
    return data[this.KEYS.BLACKLIST] || { youtube: [], twitter: [] };
  },

  async saveBlacklist(blacklist) {
    // 将传入的黑名单对象写回 storage（覆盖原有值）。
    await chrome.storage.local.set({ [this.KEYS.BLACKLIST]: blacklist });
  },

  async addToBlacklist(site, user) {
    // 将单个用户添加到特定站点的本地黑名单中（避免重复）。
    if (!this._isValidSite(site)) return false;
    const blacklist = await this.getBlacklist();
    // 通过 userId 判断是否已存在
    const exists = blacklist[site].some(item => item.userId === user.userId);
    if (exists) return false;
    blacklist[site].push({ userId: user.userId, username: user.username, addedAt: Date.now() });
    await this.saveBlacklist(blacklist);
    return true;
  },

  async removeFromBlacklist(site, userId) {
    // 从本地黑名单移除指定 userId（按站点）。返回是否成功移除。
    if (!this._isValidSite(site)) return false;
    const blacklist = await this.getBlacklist();
    const originalLength = blacklist[site].length;
    blacklist[site] = blacklist[site].filter(item => item.userId !== userId);
    if (blacklist[site].length < originalLength) {
      await this.saveBlacklist(blacklist);
      return true;
    }
    return false;
  },

  async getWhitelist() {
    // 获取本地白名单（按站点组织）
    const data = await chrome.storage.local.get(this.KEYS.WHITELIST);
    return data[this.KEYS.WHITELIST] || { youtube: [], twitter: [] };
  },

  async saveWhitelist(whitelist) {
    // 将白名单写回 storage
    await chrome.storage.local.set({ [this.KEYS.WHITELIST]: whitelist });
  },

  async addToWhitelist(site, user) {
    // 将单个用户添加到本地白名单，避免重复
    if (!this._isValidSite(site)) return false;
    const whitelist = await this.getWhitelist();
    const exists = whitelist[site].some(item => item.userId === user.userId);
    if (exists) return false;
    whitelist[site].push({ userId: user.userId, username: user.username, addedAt: Date.now() });
    await this.saveWhitelist(whitelist);
    return true;
  },

  async removeFromWhitelist(site, userId) {
    // 从白名单移除指定 userId
    if (!this._isValidSite(site)) return false;
    const whitelist = await this.getWhitelist();
    const originalLength = whitelist[site].length;
    whitelist[site] = whitelist[site].filter(item => item.userId !== userId);
    if (whitelist[site].length < originalLength) {
      await this.saveWhitelist(whitelist);
      return true;
    }
    return false;
  },

  async getRemoteBlacklistUrls() {
    // 获取用户配置的远程黑名单 JSON 文件 URL 列表
    const data = await chrome.storage.local.get(this.KEYS.REMOTE_URLS);
    return data[this.KEYS.REMOTE_URLS] || [];
  },

  async saveRemoteBlacklistUrls(urls) {
    // 保存远程黑名单 URL 列表
    await chrome.storage.local.set({ [this.KEYS.REMOTE_URLS]: urls });
  },

  async addRemoteBlacklistUrl(url) {
    // 向远程 URL 列表中新增一条（避免重复）
    const urls = await this.getRemoteBlacklistUrls();
    if (urls.includes(url)) return false;
    urls.push(url);
    await this.saveRemoteBlacklistUrls(urls);
    return true;
  },

  async removeRemoteBlacklistUrl(url) {
    // 从远程 URL 列表中删除指定条目
    const urls = await this.getRemoteBlacklistUrls();
    const index = urls.indexOf(url);
    if (index > -1) {
      urls.splice(index, 1);
      await this.saveRemoteBlacklistUrls(urls);
      return true;
    }
    return false;
  },

  async updateRemoteBlacklistUrl(oldUrl, newUrl) {
    // 更新远程 URL 列表中的某一条（替换旧 URL）
    const urls = await this.getRemoteBlacklistUrls();
    const index = urls.indexOf(oldUrl);
    if (index > -1) {
      urls[index] = newUrl;
      await this.saveRemoteBlacklistUrls(urls);
      return true;
    }
    return false;
  },

  async getSettings() {
    // 获取扩展设置
    const data = await chrome.storage.local.get(this.KEYS.SETTINGS);
    return data[this.KEYS.SETTINGS] || { language: 'en' };
  },

  async saveSettings(settings) {
    // 保存设置
    await chrome.storage.local.set({ [this.KEYS.SETTINGS]: settings });
  },

  async getLanguage() {
    // 读取当前语言设置（用于界面文本选择）
    const settings = await this.getSettings();
    return settings.language || 'en';
  },

  async setLanguage(language) {
    // 设置语言并保存
    const settings = await this.getSettings();
    settings.language = language;
    await this.saveSettings(settings);
  },

  setRemoteLoadedBlacklist(blacklist) {
    // 将已加载并合并的远程黑名单缓存到内存中（不写入 storage）
    // 这样可以避免频繁读取 storage，提高响应速度。
    this._remoteLoadedBlacklist = blacklist;
  },

  getRemoteLoadedBlacklist() {
    // 返回当前缓存的远程黑名单（用于合并或展示）
    return this._remoteLoadedBlacklist;
  },

  async exportData(options) {
    const data = {};
    // 导出黑名单数据（按选项决定导出哪些内容）
    if (options.siteBlacklist) {
      const blacklist = await this.getBlacklist();
      data.youtube = blacklist.youtube;
      data.twitter = blacklist.twitter;
      
    }
    // 导出白名单
    if (options.siteWhitelist) {
      const whitelist = await this.getWhitelist();
      data.whitelist = {
        youtube: whitelist.youtube,
        twitter: whitelist.twitter,
        
      };
    }
    // 导出远程 URL 列表
    if (options.remoteList) {
      data.remoteBlacklistUrls = await this.getRemoteBlacklistUrls();
    }
    // 导出设置
    if (options.settings) {
      data.settings = await this.getSettings();
    }
    return data;
  },

  async importData(data, options) {
    try {
      // 导入数据（会覆盖现有对应数据）
      if (options.siteBlacklist && data) {
        const blacklist = {
          youtube: data.youtube || [],
          twitter: data.twitter || []
        };
        await this.saveBlacklist(blacklist);
      }
      // 导入白名单
      if (options.siteWhitelist && data.whitelist) {
        const whitelist = {
          youtube: data.whitelist.youtube || [],
          twitter: data.whitelist.twitter || []
        };
        await this.saveWhitelist(whitelist);
      }
      // 导入远程 URL 列表
      if (options.remoteList && data.remoteBlacklistUrls) {
        await this.saveRemoteBlacklistUrls(data.remoteBlacklistUrls);
      }
      // 导入设置
      if (options.settings && data.settings) {
        await this.saveSettings(data.settings);
      }
      return true;
    } catch (error) {
      console.error('Error importing data:', error);
      return false;
    }
  },

  _isValidSite(site) {
    // 校验站点标识是否合法（仅支持 YouTube 和 Twitter）
    return ['youtube', 'twitter'].includes(site);
  }
};

// ==================== Background Script Logic ====================

// 当扩展被安装或更新时触发：初始化 StorageManager，并在首次安装时加载远程黑名单
chrome.runtime.onInstalled.addListener(async (details) => {
  console.log('SNS Blacklist installed or updated');
  await StorageManager.init();
  if (details.reason === 'install') {
    // 首次安装时主动触发加载远程黑名单
    await loadRemoteBlacklists();
  }
});

// 浏览器启动时加载远程黑名单，确保后台内存缓存可用
chrome.runtime.onStartup.addListener(async () => {
  console.log('Browser started, loading remote blacklists...');
  await loadRemoteBlacklists();
});

// 点击扩展图标时打开扩展选项页
chrome.action.onClicked.addListener(() => {
  chrome.runtime.openOptionsPage();
});

async function loadRemoteBlacklists() {
  // 负责从用户配置的远程 URL 列表中逐个 fetch JSON 并合并到一个内存对象中。
  // 合并逻辑会避免重复的 userId（通过 mergeBlacklist 实现）。
  try {
    const remoteUrls = await StorageManager.getRemoteBlacklistUrls();
    if (!remoteUrls || remoteUrls.length === 0) {
      console.log('No remote blacklist URLs configured');
      return;
    }

    // 用于将所有远程源合并为单一结构，按站点分类
    const mergedRemoteBlacklist = { youtube: [], twitter: [], bilibili: [], weibo: [] };

    // 逐个请求远程 JSON（同步按顺序请求，保持实现简单且有序的日志）
    for (const url of remoteUrls) {
      try {
        const response = await fetch(url);
        if (!response.ok) {
          console.warn(`Failed to fetch remote blacklist from ${url}: ${response.status}`);
          continue;
        }
        // 解析返回的 JSON，期望格式为 { youtube: [], twitter: [], bilibili: [], weibo: [] }
        const data = await response.json();
        if (data.youtube && Array.isArray(data.youtube)) {
          mergedRemoteBlacklist.youtube = mergeBlacklist(mergedRemoteBlacklist.youtube, data.youtube);
        }
        if (data.twitter && Array.isArray(data.twitter)) {
          mergedRemoteBlacklist.twitter = mergeBlacklist(mergedRemoteBlacklist.twitter, data.twitter);
        }
        if (data.bilibili && Array.isArray(data.bilibili)) {
          mergedRemoteBlacklist.bilibili = mergeBlacklist(mergedRemoteBlacklist.bilibili, data.bilibili);
        }
        if (data.weibo && Array.isArray(data.weibo)) {
          mergedRemoteBlacklist.weibo = mergeBlacklist(mergedRemoteBlacklist.weibo, data.weibo);
        }
        console.log(`Successfully loaded remote blacklist from ${url}`);
      } catch (error) {
        // 单条 URL 出错不影响其它 URL 的加载
        console.error(`Error fetching remote blacklist from ${url}:`, error);
      }
    }

    // 将合并结果缓存到 StorageManager 的内存字段中，供其它模块读取
    StorageManager.setRemoteLoadedBlacklist(mergedRemoteBlacklist);
    console.log('Remote blacklists loaded and merged');
  } catch (error) {
    console.error('Error loading remote blacklists:', error);
  }
}

function mergeBlacklist(existing, newItems) {
  // 合并两个黑名单数组，去除 userId 重复项，保留 existing 的顺序并追加新用户
  const existingIds = new Set(existing.map(item => item.userId));
  const uniqueNewItems = newItems.filter(item => !existingIds.has(item.userId));
  return [...existing, ...uniqueNewItems];
}

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  (async () => {
    try {
      switch (request.action) {
        case 'refreshRemoteBlacklists':
          // 强制刷新远程黑名单（重新 fetch 并更新内存缓存）
          await loadRemoteBlacklists();
          sendResponse({ success: true });
          break;

        case 'getRemoteLoadedBlacklist':
          // 返回当前内存中缓存的远程黑名单
          const blacklist = StorageManager.getRemoteLoadedBlacklist();
          sendResponse({ success: true, data: blacklist });
          break;

        case 'getCombinedBlacklist':
          // 返回“本地黑名单 + 远程黑名单”合并的结果，用于前端或内容脚本统一判断
          const userBlacklist = await StorageManager.getBlacklist();
          const remoteBlacklist = StorageManager.getRemoteLoadedBlacklist();
          const combined = {
            youtube: mergeBlacklist(userBlacklist.youtube || [], remoteBlacklist.youtube || []),
            twitter: mergeBlacklist(userBlacklist.twitter || [], remoteBlacklist.twitter || []),
            bilibili: mergeBlacklist(userBlacklist.bilibili || [], remoteBlacklist.bilibili || []),
            weibo: mergeBlacklist(userBlacklist.weibo || [], remoteBlacklist.weibo || [])
          };
          sendResponse({ success: true, data: combined });
          break;

        case 'getAllData':
          // 返回所有本地数据（黑名单、白名单）以及远程缓存黑名单
          const allBlacklist = await StorageManager.getBlacklist();
          const allWhitelist = await StorageManager.getWhitelist();
          const allRemoteBlacklist = StorageManager.getRemoteLoadedBlacklist();
          sendResponse({
            success: true,
            data: {
              blacklist: allBlacklist,
              whitelist: allWhitelist,
              remoteBlacklist: allRemoteBlacklist
            }
          });
          break;

        default:
          sendResponse({ success: false, error: 'Unknown action' });
      }
    } catch (error) {
      console.error('Error handling message:', error);
      sendResponse({ success: false, error: error.message });
    }
  })();
  return true;
});