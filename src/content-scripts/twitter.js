/**
 * SNS Blacklist - Twitter/X 内容脚本
 *
 * 功能覆盖：
 * 1. 时间线/帖子/评论区：每个用户名旁显示屏蔽/取消屏蔽切换按钮。
 * 2. 用户主页：显示屏蔽按钮，被屏蔽时隐藏页面主内容。
 * 4. 语言切换：监听 'sns-bl-language-changed' 事件，立刻刷新页面中所有已注入按钮的文本，无需刷新页面。
 */

const TwitterHandler = {
  site: 'twitter',
  // 本地黑名单缓存
  blacklistCache: null,
  // 白名单缓存
  whitelistCache: null,
  // 远程黑名单缓存
  remoteBlacklistCache: null,
  // 缓存过期时间（毫秒）
  cacheExpiry: 60000,
  // 上次缓存刷新时间
  lastCacheTime: 0,
  // 已处理的 DOM 元素集合（防止重复处理）
  processedElements: new WeakSet(),
  // 防抖定时器句柄
  processTimeout: null,

  /**
   * 初始化：加载 i18n、刷新缓存、处理页面、设置 MutationObserver 和定时缓存刷新。
   * 同时监听语言变化事件，实时更新页面中的按钮文本。
   */
  async init() {
    try {
      await i18n_sns_bl.init();
    } catch (e) {
      console.warn('i18n init failed in twitter content script', e);
    }
    console.log('SNS Blacklist: Twitter/X handler initialized');

    // 监听语言变化事件：重新加载 i18n 后，刷新页面中所有已注入按钮的文本
    document.addEventListener('sns-bl-language-changed', async () => {
      try {
        // i18n_sns_bl 已在事件派发前完成 forceReload，此处直接刷新 UI
        this.refreshAllButtonTexts();
      } catch (e) {
        console.warn('Error refreshing button texts after language change', e);
      }
    });

    await this.refreshCaches();
    this.processPage();
    this.setupObserver();
    // 定时刷新缓存，保持数据同步
    setInterval(() => this.refreshCaches(), this.cacheExpiry);
  },

  /**
   * 刷新黑名单/白名单/远程黑名单缓存。
   * 优先通过 background 消息获取，失败时直接读取 storage。
   */
  async refreshCaches() {
    try {
      const response = await chrome.runtime.sendMessage({ action: 'getAllData' });
      if (response && response.success) {
        this.blacklistCache = response.data.blacklist;
        this.whitelistCache = response.data.whitelist;
        this.remoteBlacklistCache = response.data.remoteBlacklist;
        this.lastCacheTime = Date.now();
      }
    } catch (error) {
      this.blacklistCache = await StorageManager.getBlacklist();
      this.whitelistCache = await StorageManager.getWhitelist();
      this.remoteBlacklistCache = StorageManager.getRemoteLoadedBlacklist();
    }
  },

  /**
   * 判断用户是否在白名单中
   * @param {string} userId
   * @returns {boolean}
   */
  isUserWhitelisted(userId) {
    if (!this.whitelistCache || !userId) return false;
    return this.whitelistCache[this.site]?.some(item => item.userId === userId) || false;
  },

  /**
   * 判断用户是否在用户自定义黑名单中
   * @param {string} userId
   * @returns {boolean}
   */
  isUserInUserBlacklist(userId) {
    if (!this.blacklistCache || !userId) return false;
    return this.blacklistCache[this.site]?.some(item => item.userId === userId) || false;
  },

  /**
   * 判断用户是否在远程加载的黑名单中
   * @param {string} userId
   * @returns {boolean}
   */
  isUserInRemoteBlacklist(userId) {
    if (!this.remoteBlacklistCache || !userId) return false;
    return this.remoteBlacklistCache[this.site]?.some(item => item.userId === userId) || false;
  },

  /**
   * 判断用户是否应被屏蔽（白名单优先，白名单用户不屏蔽）
   * @param {string} userId
   * @returns {boolean}
   */
  isUserBlocked(userId) {
    if (this.isUserWhitelisted(userId)) return false;
    return this.isUserInUserBlacklist(userId) || this.isUserInRemoteBlacklist(userId);
  },

  /**
   * 设置 MutationObserver，监听 DOM 变化（X.com 为 SPA），
   * 有新节点添加时延迟处理页面。
   */
  setupObserver() {
    const observer = new MutationObserver((mutations) => {
      let shouldProcess = false;
      for (const mutation of mutations) {
        if (mutation.addedNodes.length > 0) {
          shouldProcess = true;
          break;
        }
      }
      if (shouldProcess) {
        clearTimeout(this.processTimeout);
        this.processTimeout = setTimeout(() => this.processPage(), 100);
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
  },

  /**
   * 根据当前页面 URL 决定处理逻辑：
   * - 帖子页面 → processTweetPage
   * - 用户主页 → processProfilePage
   * - 其他（时间线等） → processTimeline
   */
  processPage() {
    const url = window.location.href;
    if (url.includes('/status/') || url.includes('/tweet/')) {
      this.processTweetPage();
    } else if (this.isProfilePage(url)) {
      this.processProfilePage();
    }
    this.processTimeline();
  },

  /**
   * 判断当前 URL 是否为用户主页（排除系统保留路径）
   * @param {string} url
   * @returns {boolean}
   */
  isProfilePage(url) {
    const match = url.match(/x\.com\/(\w+)\/?$/);
    if (match) {
      const username = match[1];
      const reservedPaths = ['home', 'explore', 'notifications', 'messages', 'settings', 'search', 'i'];
      return !reservedPaths.includes(username.toLowerCase());
    }
    return false;
  },

  /**
   * 处理时间线/帖子列表中的每条推文。
   * 对于白名单用户显示白名单图标；对于黑名单用户显示屏蔽占位符；其余添加屏蔽按钮。
   */
  processTimeline() {
    const tweetSelectors = ['article[data-testid="tweet"]', 'article'];
    for (const selector of tweetSelectors) {
      const tweets = document.querySelectorAll(selector);
      for (const tweet of tweets) {
        if (this.processedElements.has(tweet)) continue;
        this.processedElements.add(tweet);

        const userInfo = this.extractTweetAuthor(tweet);
        if (!userInfo) continue;

        if (this.isUserWhitelisted(userInfo.userId)) {
          const userNameElement = tweet.querySelector('[data-testid="User-Name"]');
          if (userNameElement) this.addWhitelistIcon(userNameElement);
          continue;
        }

        if (this.isUserBlocked(userInfo.userId)) {
          this.hideElementWithPlaceholder(tweet, userInfo);
        } else {
          this.addToggleButtonToTweet(tweet, userInfo);
        }
      }
    }
  },

  /**
   * 处理单条帖子页面：主帖不屏蔽但添加按钮，处理评论区。
   */
  processTweetPage() {
    const mainTweet = document.querySelector('article[data-testid="tweet"]:first-of-type');
    if (mainTweet && !this.processedElements.has(mainTweet)) {
      this.processedElements.add(mainTweet);
      const userInfo = this.extractTweetAuthor(mainTweet);
      if (userInfo) {
        if (this.isUserWhitelisted(userInfo.userId)) {
          const userNameElement = mainTweet.querySelector('[data-testid="User-Name"]');
          if (userNameElement) this.addWhitelistIcon(userNameElement);
        } else {
          this.addToggleButtonToTweet(mainTweet, userInfo);
        }
      }
    }
    this.processReplies();
  },

  /**
   * 处理帖子页面下方的评论（跳过第一条，即主帖）。
   */
  processReplies() {
    const replies = document.querySelectorAll('article[data-testid="tweet"]');
    for (const reply of replies) {
      if (reply.matches(':first-of-type')) continue;
      if (this.processedElements.has(reply)) continue;
      this.processedElements.add(reply);

      const userInfo = this.extractTweetAuthor(reply);
      if (!userInfo) continue;

      if (this.isUserWhitelisted(userInfo.userId)) {
        const userNameElement = reply.querySelector('[data-testid="User-Name"]');
        if (userNameElement) this.addWhitelistIcon(userNameElement);
        continue;
      }

      if (this.isUserBlocked(userInfo.userId)) {
        this.hideElementWithPlaceholder(reply, userInfo);
      } else {
        this.addToggleButtonToTweet(reply, userInfo);
      }
    }
  },

  /**
   * 处理用户主页：
   * - 在顶部 UserName 元素旁添加屏蔽按钮（或白名单图标）。
   * - 若用户被屏蔽，用 CSS 隐藏主内容区域并显示屏蔽占位。
   */
  processProfilePage() {
    const userInfo = this.extractProfileUserInfo();
    if (!userInfo) return;

    const userNameElement = document.querySelector('[data-testid="UserName"]');
    if (userNameElement && !userNameElement.dataset.snsBlBtnAdded) {
      userNameElement.dataset.snsBlBtnAdded = 'true';
      if (this.isUserWhitelisted(userInfo.userId)) {
        this.addWhitelistIcon(userNameElement);
      } else {
        this.addToggleButton(userNameElement, userInfo);
      }
    }

    if (this.isUserWhitelisted(userInfo.userId)) return;

    if (this.isUserBlocked(userInfo.userId)) {
      const mainContent = document.querySelector('[data-testid="primaryColumn"], main');
      if (mainContent && !mainContent.dataset.snsBlBlocked) {
        mainContent.dataset.snsBlBlocked = 'true';

        const blockedNotice = document.createElement('div');
        blockedNotice.className = 'sns-bl-blocked';
        blockedNotice.style.cssText = 'margin: 20px; padding: 40px; text-align: center;';
        blockedNotice.innerHTML = `
          <span class="sns-bl-blocked-text" style="font-size: 18px;">
            <span class="material-icons" style="font-size: 24px;">block</span>
            <span data-sns-bl-i18n="contentBlocked">${i18n_sns_bl.getMessage('contentBlocked')}</span>
          </span>
          <button class="sns-bl-show-btn" style="margin-top: 16px;">
            <span class="material-icons">visibility</span>
            <span data-sns-bl-i18n="showButton">${i18n_sns_bl.getMessage('showButton')}</span>
          </button>
        `;

        const showBtn = blockedNotice.querySelector('.sns-bl-show-btn');
        showBtn.addEventListener('click', () => {
          mainContent.style.height = '';
          mainContent.style.overflow = '';
          mainContent.style.visibility = '';
          mainContent.dataset.snsBlBlocked = 'shown';
          blockedNotice.remove();
        });

        // 使用 CSS 隐藏保留布局，避免破坏 Flex/Grid 布局
        mainContent.style.height = '0';
        mainContent.style.overflow = 'hidden';
        mainContent.style.visibility = 'hidden';
        mainContent.parentNode.insertBefore(blockedNotice, mainContent);
      }
    }
  },

  // ===================== DOM 操作工具方法 =====================

  /**
   * 用 CSS 视觉隐藏方式（不改变 display）隐藏元素，并在其前方插入屏蔽占位符。
   * 保留布局占位，防止破坏 Flex/Grid 布局。
   * @param {HTMLElement} element - 要隐藏的元素
   * @param {{userId: string, username: string}} userInfo
   */
  hideElementWithPlaceholder(element, userInfo) {
    if (element.dataset.snsBlProcessed === 'true') return;
    element.dataset.snsBlProcessed = 'true';

    const blockedNotice = document.createElement('div');
    blockedNotice.className = 'sns-bl-blocked';
    blockedNotice.dataset.snsBlNotice = 'true';
    blockedNotice.innerHTML = `
      <span class="sns-bl-blocked-text">
        <span class="material-icons">block</span>
        <span data-sns-bl-i18n="contentBlocked">${i18n_sns_bl.getMessage('contentBlocked')}</span>
      </span>
      <button class="sns-bl-show-btn" data-user-id="${userInfo.userId}">
        <span class="material-icons">visibility</span>
        <span data-sns-bl-i18n="showButton">${i18n_sns_bl.getMessage('showButton')}</span>
      </button>
    `;

    const showBtn = blockedNotice.querySelector('.sns-bl-show-btn');
    showBtn.addEventListener('click', () => {
      // 恢复元素显示
      element.style.height = '';
      element.style.overflow = '';
      element.style.visibility = '';
      element.dataset.snsBlProcessed = 'shown';
      blockedNotice.remove();
      this.addToggleButtonToTweet(element, userInfo);
    });

    // 使用 CSS 隐藏，保留 DOM 结构和布局
    element.style.height = '0';
    element.style.overflow = 'hidden';
    element.style.visibility = 'hidden';
    element.parentNode.insertBefore(blockedNotice, element);
  },

  /**
   * 在容器元素中添加白名单图标（不可点击，仅作标识）。
   * 若已存在则跳过。
   * @param {HTMLElement} container
   */
  addWhitelistIcon(container) {
    if (container.querySelector('.sns-bl-whitelist-icon')) return;
    const icon = document.createElement('span');
    icon.className = 'sns-bl-whitelist-icon';
    icon.title = i18n_sns_bl.getMessage('whitelistUser') || '白名单用户';
    icon.innerHTML = '<span class="material-icons" style="color: #4caf50; font-size: 18px; vertical-align: middle; margin-left: 8px;">verified_user</span>';
    container.appendChild(icon);
  },

  /**
   * 在指定容器中添加通用屏蔽/取消屏蔽切换按钮。
   * 若已存在按钮则跳过。
   * @param {HTMLElement} container
   * @param {{userId: string, username: string}} userInfo
   */
  addToggleButton(container, userInfo) {
    if (container.querySelector('.sns-bl-btn')) return;

    const button = document.createElement('button');
    button.className = 'sns-bl-btn';
    button.dataset.userId = userInfo.userId;
    button.dataset.username = userInfo.username;

    this.updateButtonState(button, userInfo.userId);

    button.addEventListener('click', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      await this.handleToggleClick(button, userInfo);
    });

    container.appendChild(button);
  },

  /**
   * 在帖子元素内的 [data-testid="User-Name"] 中添加屏蔽切换按钮。
   * @param {HTMLElement} tweetElement
   * @param {{userId: string, username: string}} userInfo
   */
  addToggleButtonToTweet(tweetElement, userInfo) {
    const userNameElement = tweetElement.querySelector('[data-testid="User-Name"]');
    if (!userNameElement) return;
    if (userNameElement.querySelector('.sns-bl-btn')) return;

    const button = document.createElement('button');
    button.className = 'sns-bl-btn';
    button.dataset.userId = userInfo.userId;
    button.dataset.username = userInfo.username;

    this.updateButtonState(button, userInfo.userId);

    button.addEventListener('click', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      await this.handleToggleClick(button, userInfo);
    });

    userNameElement.appendChild(button);
  },

  /**
   * 处理屏蔽/取消屏蔽按钮点击逻辑：
   * - 若用户在自定义黑名单中：直接移除。
   * - 若用户在远程黑名单中：弹出确认，用户确认后加入白名单强制解封。
   * - 若用户未被屏蔽：添加到自定义黑名单。
   * @param {HTMLElement} button - 被点击的按钮
   * @param {{userId: string, username: string}} userInfo
   */
  async handleToggleClick(button, userInfo) {
    const currentBlocked = this.isUserBlocked(userInfo.userId);

    if (currentBlocked) {
      const inUserBlacklist = this.isUserInUserBlacklist(userInfo.userId);
      const inRemoteBlacklist = this.isUserInRemoteBlacklist(userInfo.userId);

      if (inUserBlacklist) {
        await StorageManager.removeFromBlacklist(this.site, userInfo.userId);
      } else if (inRemoteBlacklist) {
        const confirmAdd = confirm(
          i18n_sns_bl.getMessage('remoteUnblockConfirm') ||
          '该黑名单来自于远程文件，不能在本地解除屏蔽。是否将该用户加入白名单，强行解封？'
        );
        if (confirmAdd) {
          await StorageManager.addToWhitelist(this.site, userInfo);
        } else {
          return;
        }
      }
    } else {
      await StorageManager.addToBlacklist(this.site, userInfo);
    }

    await this.refreshCaches();
    this.updateButtonState(button, userInfo.userId);
  },

  /**
   * 根据当前屏蔽状态更新按钮的图标和 tooltip。
   * 使用 data-sns-bl-i18n-title 属性标记 tooltip 的 i18n key，
   * 便于语言切换时统一刷新。
   * @param {HTMLElement} button
   * @param {string} userId
   */
  updateButtonState(button, userId) {
    const isBlocked = this.isUserBlocked(userId);
    if (isBlocked) {
      button.classList.add('unblock');
      button.setAttribute('data-sns-bl-i18n-title', 'unblockButtonTooltip');
      button.title = i18n_sns_bl.getMessage('unblockButtonTooltip');
      button.innerHTML = '<span class="material-icons">remove_circle</span>';
    } else {
      button.classList.remove('unblock');
      button.setAttribute('data-sns-bl-i18n-title', 'blockButtonTooltip');
      button.title = i18n_sns_bl.getMessage('blockButtonTooltip');
      button.innerHTML = '<span class="material-icons">block</span>';
    }
  },

  /**
   * 语言切换后，刷新页面中所有已注入元素的文本内容。
   * 使用 data-sns-bl-i18n 和 data-sns-bl-i18n-title 属性定位需要更新的元素。
   */
  refreshAllButtonTexts() {
    // 刷新所有带 data-sns-bl-i18n 的文本节点
    document.querySelectorAll('[data-sns-bl-i18n]').forEach(el => {
      const key = el.getAttribute('data-sns-bl-i18n');
      const msg = i18n_sns_bl.getMessage(key);
      if (msg) el.textContent = msg;
    });

    // 刷新所有带 data-sns-bl-i18n-title 的 tooltip
    document.querySelectorAll('[data-sns-bl-i18n-title]').forEach(el => {
      const key = el.getAttribute('data-sns-bl-i18n-title');
      const msg = i18n_sns_bl.getMessage(key);
      if (msg) el.title = msg;
    });

    // 刷新白名单图标 tooltip
    document.querySelectorAll('.sns-bl-whitelist-icon').forEach(el => {
      el.title = i18n_sns_bl.getMessage('whitelistUser') || '白名单用户';
    });

  },

  // ===================== 信息提取工具方法 =====================

  /**
   * 从帖子元素中提取作者信息（userId 使用 @handle，username 为显示名）。
   * @param {HTMLElement} tweetElement
   * @returns {{userId: string, username: string} | null}
   */
  extractTweetAuthor(tweetElement) {
    const userNameElement = tweetElement.querySelector('[data-testid="User-Name"]');
    if (!userNameElement) return null;

    const userLink = userNameElement.querySelector('a[href^="/"]');
    if (!userLink) return null;

    const href = userLink.getAttribute('href');
    if (!href) return null;

    const handleMatch = href.match(/^\/(\w+)$/);
    if (!handleMatch) return null;

    const userId = handleMatch[1];
    const nameElement = userLink.querySelector('span') || userLink;
    const username = nameElement.textContent?.trim() || userId;

    return { userId, username };
  },

  /**
   * 从用户主页 URL 和页面元素中提取主页用户信息。
   * @returns {{userId: string, username: string} | null}
   */
  extractProfileUserInfo() {
    const url = window.location.href;
    const match = url.match(/x\.com\/(\w+)\/?$/);
    if (!match) return null;

    const userId = match[1];
    const nameElement = document.querySelector('[data-testid="UserName"]');
    const username = nameElement ? nameElement.textContent.trim() : userId;

    return { userId, username };
  }
};

// 等待 DOM 就绪后初始化
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => TwitterHandler.init());
} else {
  TwitterHandler.init();
}
