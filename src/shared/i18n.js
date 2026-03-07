/**
 * SNS Blacklist - i18n工具模块
 *
 * 用途说明：
 * 这个模块提供国际化支持，用于内容脚本和选项页面中的文本翻译。
 * 当用户在选项页面切换语言时，通过 chrome.storage.onChanged 监听到变化，
 * 重新加载语言包，并派发 'sns-bl-language-changed' 事件，
 * 各内容脚本收到该事件后，立刻重新渲染页面中已注入的按钮文本（无需刷新页面）。
 */

/**
 * i18n_sns_bl对象
 * 用途：提供获取翻译文本的接口（使用唯一名称避免与页面全局变量冲突）
 */
const i18n_sns_bl = {
  // 当前已加载的翻译消息字典
  _messages: {},
  // 当前已加载的语言代码
  _currentLang: null,

  /**
   * 初始化 i18n（加载用户选择的语言文件）
   * 如果语言未变化且消息已加载，跳过重复加载。
   */
  async init() {
    try {
      const lang = await StorageManager.getLanguage();
      if (lang && lang === this._currentLang && Object.keys(this._messages).length > 0) return;
      this._currentLang = lang || null;
      await this._loadMessages(this._currentLang);
    } catch (e) {
      console.warn('i18n init error:', e);
    }
  },

  /**
   * 强制重新加载指定语言包（忽略缓存判断）
   * 用于语言切换后确保消息立即更新。
   * @param {string} lang - 语言代码，如 'zh_CN' 或 'en'
   */
  async forceReload(lang) {
    this._currentLang = lang || null;
    await this._loadMessages(this._currentLang);
  },

  /**
   * 内部方法：从扩展 _locales 目录加载指定语言的 messages.json
   * @param {string} lang
   */
  async _loadMessages(lang) {
    this._messages = {};
    if (!lang) return;
    try {
      const url = chrome.runtime.getURL(`_locales/${lang}/messages.json`);
      const res = await fetch(url);
      if (!res.ok) throw new Error('failed to fetch locale');
      const json = await res.json();
      // messages.json 结构：{ key: { message: '...' } }
      Object.keys(json).forEach(k => {
        try {
          this._messages[k] = json[k].message || '';
        } catch (e) {
          this._messages[k] = '';
        }
      });
    } catch (e) {
      console.warn('Failed to load locale file for', lang, e);
      this._messages = {};
    }
  },

  /**
   * 获取翻译文本（优先使用用户选择的语言文件，失败则回退到 chrome.i18n）
   * @param {string} key - i18n 消息键名
   * @returns {string} 翻译后的字符串
   */
  getMessage(key) {
    try {
      if (this._messages && this._messages[key]) return this._messages[key];
      return chrome.i18n.getMessage ? chrome.i18n.getMessage(key) || key : key;
    } catch (e) {
      return key;
    }
  }
};

/**
 * 监听 chrome.storage 中设置项的变化。
 * 当 language 字段发生变化时：
 *   1. 强制重新加载对应语言包（forceReload），确保 getMessage 立即返回新语言文本。
 *   2. 向 document 派发 'sns-bl-language-changed' 自定义事件，
 *      供内容脚本监听后刷新已注入到页面中的按钮和提示文本。
 */
chrome.storage && chrome.storage.onChanged && chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes && changes.settings) {
    const newLang = changes.settings.newValue && changes.settings.newValue.language;
    if (!newLang) return;
    (async () => {
      try {
        await i18n_sns_bl.forceReload(newLang);
        try {
          document.dispatchEvent(new CustomEvent('sns-bl-language-changed', { detail: { language: newLang } }));
        } catch (e) {
          // Service Worker 等无 document 的环境中忽略
        }
      } catch (e) {
        console.warn('Error during language change handling', e);
      }
    })();
  }
});
