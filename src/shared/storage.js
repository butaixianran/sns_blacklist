/**
 * SNS Blacklist - 存储管理模块
 * 
 * 用途说明：
 * 这个模块负责管理扩展的所有数据存储操作，包括：
 * 1. 用户自定义黑名单（按网站分类）
 * 2. 用户自定义白名单（按网站分类）
 * 3. 远程黑名单URL列表
 * 4. 用户设置（语言等）
 * 5. 从远程加载的黑名单（内存中，不持久化）
 */

/**
 * StorageManager对象
 * 用途：提供统一的存储管理接口
 */
const StorageManager = {
  /**
   * 存储键名常量
   * 用途：定义所有存储项的键名，避免硬编码
   */
  KEYS: {
    BLACKLIST: 'sns_blacklist',
    WHITELIST: 'sns_whitelist',
    REMOTE_URLS: 'remote_blacklist_urls',
    SETTINGS: 'settings'
  },

  /**
   * 从远程加载的黑名单（仅保存在内存中，不持久化）
   * 用途：存储从远程JSON文件加载的黑名单数据
   */
  _remoteLoadedBlacklist: {
    youtube: [],
    twitter: []
  },

  /**
   * 初始化存储
   * 用途：设置默认数据结构
   */
  async init() {
    const data = await chrome.storage.local.get([
      this.KEYS.BLACKLIST,
      this.KEYS.WHITELIST,
      this.KEYS.REMOTE_URLS,
      this.KEYS.SETTINGS
    ]);

    // 初始化黑名单数据结构（仅保留 YouTube 和 Twitter）
    if (!data[this.KEYS.BLACKLIST]) {
      await chrome.storage.local.set({
        [this.KEYS.BLACKLIST]: {
          youtube: [],
          twitter: []
        }
      });
    }

    // 初始化白名单数据结构（仅保留 YouTube 和 Twitter）
    if (!data[this.KEYS.WHITELIST]) {
      await chrome.storage.local.set({
        [this.KEYS.WHITELIST]: {
          youtube: [],
          twitter: []
        }
      });
    }

    // 初始化远程URL列表
    if (!data[this.KEYS.REMOTE_URLS]) {
      await chrome.storage.local.set({
        [this.KEYS.REMOTE_URLS]: []
      });
    }

    // 初始化设置
    if (!data[this.KEYS.SETTINGS]) {
      await chrome.storage.local.set({
        [this.KEYS.SETTINGS]: {
          language: 'en'
        }
      });
    }
  },

  // ==================== 黑名单操作 ====================

  /**
   * 获取用户自定义黑名单
   * @returns {Promise<Object>} - 返回各网站的黑名单对象
   */
  async getBlacklist() {
    const data = await chrome.storage.local.get(this.KEYS.BLACKLIST);
    return data[this.KEYS.BLACKLIST] || {
      youtube: [],
      twitter: []
    };
  },

  /**
   * 保存用户自定义黑名单
   * @param {Object} blacklist - 黑名单对象
   */
  async saveBlacklist(blacklist) {
    await chrome.storage.local.set({
      [this.KEYS.BLACKLIST]: blacklist
    });
  },

  /**
   * 添加用户到黑名单
   * @param {string} site - 网站名称
   * @param {Object} user - 用户信息对象 {userId, username}
   * @returns {Promise<boolean>} - 是否添加成功
   */
  async addToBlacklist(site, user) {
    if (!this._isValidSite(site)) return false;

    const blacklist = await this.getBlacklist();
    const exists = blacklist[site].some(item => item.userId === user.userId);
    if (exists) return false;

    blacklist[site].push({
      userId: user.userId,
      username: user.username,
      addedAt: Date.now()
    });

    await this.saveBlacklist(blacklist);
    return true;
  },

  /**
   * 从黑名单移除用户
   * @param {string} site - 网站名称
   * @param {string} userId - 用户ID
   * @returns {Promise<boolean>} - 是否移除成功
   */
  async removeFromBlacklist(site, userId) {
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

  // ==================== 白名单操作 ====================

  /**
   * 获取用户自定义白名单
   * @returns {Promise<Object>} - 返回各网站的白名单对象
   */
  async getWhitelist() {
    const data = await chrome.storage.local.get(this.KEYS.WHITELIST);
    return data[this.KEYS.WHITELIST] || {
      youtube: [],
      twitter: []
    };
  },

  /**
   * 保存用户自定义白名单
   * @param {Object} whitelist - 白名单对象
   */
  async saveWhitelist(whitelist) {
    await chrome.storage.local.set({
      [this.KEYS.WHITELIST]: whitelist
    });
  },

  /**
   * 添加用户到白名单
   * @param {string} site - 网站名称
   * @param {Object} user - 用户信息对象 {userId, username}
   * @returns {Promise<boolean>} - 是否添加成功
   */
  async addToWhitelist(site, user) {
    if (!this._isValidSite(site)) return false;

    const whitelist = await this.getWhitelist();
    const exists = whitelist[site].some(item => item.userId === user.userId);
    if (exists) return false;

    whitelist[site].push({
      userId: user.userId,
      username: user.username,
      addedAt: Date.now()
    });

    await this.saveWhitelist(whitelist);
    return true;
  },

  /**
   * 从白名单移除用户
   * @param {string} site - 网站名称
   * @param {string} userId - 用户ID
   * @returns {Promise<boolean>} - 是否移除成功
   */
  async removeFromWhitelist(site, userId) {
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

  /**
   * 检查用户是否在白名单中
   * @param {string} site - 网站名称
   * @param {string} userId - 用户ID
   * @returns {Promise<boolean>} - 是否在白名单中
   */
  async isUserWhitelisted(site, userId) {
    if (!this._isValidSite(site) || !userId) return false;
    const whitelist = await this.getWhitelist();
    return whitelist[site].some(item => item.userId === userId);
  },

  // ==================== 检查用户状态 ====================

  /**
   * 检查用户状态
   * @param {string} site - 网站名称
   * @param {string} userId - 用户ID
   * @returns {Promise<Object>} - {isWhitelisted, isInUserBlacklist, isInRemoteBlacklist}
   */
  async checkUserStatus(site, userId) {
    if (!this._isValidSite(site) || !userId) {
      return { isWhitelisted: false, isInUserBlacklist: false, isInRemoteBlacklist: false };
    }

    // 先检查白名单
    const whitelist = await this.getWhitelist();
    const isWhitelisted = whitelist[site].some(item => item.userId === userId);
    if (isWhitelisted) {
      return { isWhitelisted: true, isInUserBlacklist: false, isInRemoteBlacklist: false };
    }

    // 检查用户自定义黑名单
    const blacklist = await this.getBlacklist();
    const isInUserBlacklist = blacklist[site].some(item => item.userId === userId);

    // 检查远程黑名单
    const remoteBlacklist = this._remoteLoadedBlacklist;
    const isInRemoteBlacklist = remoteBlacklist[site]?.some(item => item.userId === userId) || false;

    return { isWhitelisted, isInUserBlacklist, isInRemoteBlacklist };
  },

  // ==================== 远程黑名单操作 ====================

  async getRemoteBlacklistUrls() {
    const data = await chrome.storage.local.get(this.KEYS.REMOTE_URLS);
    return data[this.KEYS.REMOTE_URLS] || [];
  },

  async saveRemoteBlacklistUrls(urls) {
    await chrome.storage.local.set({
      [this.KEYS.REMOTE_URLS]: urls
    });
  },

  async addRemoteBlacklistUrl(url) {
    const urls = await this.getRemoteBlacklistUrls();
    if (urls.includes(url)) return false;
    urls.push(url);
    await this.saveRemoteBlacklistUrls(urls);
    return true;
  },

  async removeRemoteBlacklistUrl(url) {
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
    const urls = await this.getRemoteBlacklistUrls();
    const index = urls.indexOf(oldUrl);
    if (index > -1) {
      urls[index] = newUrl;
      await this.saveRemoteBlacklistUrls(urls);
      return true;
    }
    return false;
  },

  // ==================== 设置操作 ====================

  async getSettings() {
    const data = await chrome.storage.local.get(this.KEYS.SETTINGS);
    return data[this.KEYS.SETTINGS] || { language: 'en' };
  },

  async saveSettings(settings) {
    await chrome.storage.local.set({
      [this.KEYS.SETTINGS]: settings
    });
  },

  async getLanguage() {
    const settings = await this.getSettings();
    return settings.language || 'en';
  },

  async setLanguage(language) {
    const settings = await this.getSettings();
    settings.language = language;
    await this.saveSettings(settings);
  },

  // ==================== 远程黑名单内存存储 ====================

  setRemoteLoadedBlacklist(blacklist) {
    this._remoteLoadedBlacklist = blacklist;
  },

  getRemoteLoadedBlacklist() {
    return this._remoteLoadedBlacklist;
  },

  // ==================== 导入导出 ====================

  async exportData(options) {
    const data = {};

    if (options.siteBlacklist) {
      const blacklist = await this.getBlacklist();
      data.youtube = blacklist.youtube;
      data.twitter = blacklist.twitter;
      
    }

    if (options.siteWhitelist) {
      const whitelist = await this.getWhitelist();
      data.whitelist = {
        youtube: whitelist.youtube,
        twitter: whitelist.twitter,
        
      };
    }

    if (options.remoteList) {
      data.remoteBlacklistUrls = await this.getRemoteBlacklistUrls();
    }

    if (options.settings) {
      data.settings = await this.getSettings();
    }

    return data;
  },

  async importData(data, options) {
    try {
      if (options.siteBlacklist && data) {
        const blacklist = {
          youtube: data.youtube || [],
          twitter: data.twitter || []
        };
        await this.saveBlacklist(blacklist);
      }

      if (options.siteWhitelist && data.whitelist) {
        const whitelist = {
          youtube: data.whitelist.youtube || [],
          twitter: data.whitelist.twitter || []
        };
        await this.saveWhitelist(whitelist);
      }

      if (options.remoteList && data.remoteBlacklistUrls) {
        await this.saveRemoteBlacklistUrls(data.remoteBlacklistUrls);
      }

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
    return ['youtube', 'twitter'].includes(site);
  }
};