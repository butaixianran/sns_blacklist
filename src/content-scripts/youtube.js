/**
 * SNS Blacklist - YouTube 内容脚本
 *
 * 功能覆盖：
 * 1. 视频列表：隐藏黑名单用户的视频卡片。
 * 2. 视频播放页：上传者信息区添加屏蔽按钮；评论区每个用户旁添加屏蔽按钮。
 * 3. 频道首页：在操作区添加屏蔽按钮；被屏蔽时隐藏主内容。
 * 4. 语言切换：监听 'sns-bl-language-changed' 事件，立刻刷新所有已注入按钮的文本，无需刷新页面。
 */

const YouTubeHandler = {
  site: 'youtube',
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
  // 已处理元素集合（防止重复处理）
  processedElements: new WeakSet(),
  // 防抖定时器句柄
  processTimeout: null,

  /**
   * 初始化：加载 i18n、刷新缓存、处理页面、设置 Observer 和定时缓存刷新。
   * 同时监听语言变化事件，实时更新页面中的按钮文本。
   */
  async init() {
    try {
      await i18n_sns_bl.init();
    } catch (e) {
      console.warn('i18n init failed in youtube content script', e);
    }
    console.log('SNS Blacklist: YouTube handler initialized');

    // 监听语言变化事件：i18n_sns_bl 已完成 forceReload，直接刷新 UI 文本
    document.addEventListener('sns-bl-language-changed', () => {
      try {
        this.refreshAllButtonTexts();
      } catch (e) {
        console.warn('Error refreshing button texts after language change', e);
      }
    });

    await this.refreshCaches();
    this.processPage();
    this.setupObserver();
    // 定时刷新缓存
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

  /** 判断用户是否在白名单中 */
  isUserWhitelisted(userId) {
    if (!this.whitelistCache || !userId) return false;
    return this.whitelistCache[this.site]?.some(item => item.userId === userId) || false;
  },

  /** 判断用户是否在用户自定义黑名单中 */
  isUserInUserBlacklist(userId) {
    if (!this.blacklistCache || !userId) return false;
    return this.blacklistCache[this.site]?.some(item => item.userId === userId) || false;
  },

  /** 判断用户是否在远程黑名单中 */
  isUserInRemoteBlacklist(userId) {
    if (!this.remoteBlacklistCache || !userId) return false;
    return this.remoteBlacklistCache[this.site]?.some(item => item.userId === userId) || false;
  },

  /** 判断用户是否应被屏蔽（白名单优先） */
  isUserBlocked(userId) {
    if (this.isUserWhitelisted(userId)) return false;
    return this.isUserInUserBlacklist(userId) || this.isUserInRemoteBlacklist(userId);
  },

  /**
   * 设置 MutationObserver 监听 DOM 变化（YouTube 为 SPA）。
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
   * 根据 URL 决定处理哪种页面类型。
   */
  processPage() {
    const url = window.location.href;
    if (url.includes('/watch')) {
      this.processVideoPage();
    } else if (url.includes('/@') || url.includes('/channel/') || url.includes('/c/')) {
      this.processChannelPage();
    } else {
      this.processVideoList();
    }
  },

  /**
   * 视频播放页：处理上传者信息区和评论区。
   */
  processVideoPage() {
    this.processUploadInfo();
    this.processComments();
  },

  /**
   * 处理视频上传者信息区域（#upload-info）。
   * 在此区域内添加屏蔽切换按钮。
   */
  processUploadInfo() {
    const uploadInfos = document.querySelectorAll('#upload-info');
    for (const uploadInfo of uploadInfos) {
      if (uploadInfo.dataset.snsBlBtnAdded) continue;
      uploadInfo.dataset.snsBlBtnAdded = 'true';

      const authorLink = uploadInfo.querySelector('a.yt-simple-endpoint, a');
      if (!authorLink) continue;

      const userInfo = this.extractUserInfo(authorLink);
      if (!userInfo) continue;

      if (this.isUserWhitelisted(userInfo.userId)) {
        this.addWhitelistIcon(uploadInfo);
        continue;
      }

      this.addToggleButton(uploadInfo, userInfo, true);
    }
  },

  /**
   * 处理评论区中的每条评论。
   * 黑名单用户：用 CSS 隐藏并显示占位符。
   * 其他用户：在 #header-author 旁添加屏蔽按钮。
   */
  processComments() {
    const commentSelectors = ['ytd-comment-renderer', 'ytd-comment-thread-renderer'];
    for (const selector of commentSelectors) {
      const comments = document.querySelectorAll(selector);
      for (const comment of comments) {
        if (this.processedElements.has(comment)) continue;
        this.processedElements.add(comment);

        const authorLink = comment.querySelector('#author-text');
        if (!authorLink) continue;

        const userInfo = this.extractUserInfo(authorLink);
        if (!userInfo) continue;

        if (this.isUserWhitelisted(userInfo.userId)) {
          const headerAuthor = comment.querySelector('#header-author');
          if (headerAuthor) this.addWhitelistIcon(headerAuthor);
          continue;
        }

        if (this.isUserBlocked(userInfo.userId)) {
          this.hideElementWithPlaceholder(comment, userInfo);
        } else {
          const headerAuthor = comment.querySelector('#header-author');
          if (headerAuthor && !headerAuthor.dataset.snsBlBtnAdded) {
            headerAuthor.dataset.snsBlBtnAdded = 'true';
            this.addToggleButton(headerAuthor, userInfo, true);
          }
        }
      }
    }
  },

  /**
   * 处理视频列表页面，隐藏黑名单用户的视频卡片（无占位符，直接 CSS 隐藏）。
   */
  processVideoList() {
    const videoSelectors = ['ytd-video-renderer', 'ytd-grid-video-renderer', 'ytd-compact-video-renderer', 'ytd-rich-item-renderer'];
    for (const selector of videoSelectors) {
      const videos = document.querySelectorAll(selector);
      for (const video of videos) {
        if (this.processedElements.has(video)) continue;
        this.processedElements.add(video);

        const authorLink = video.querySelector('a.yt-formatted-string, #channel-name a, #text-container a');
        if (!authorLink) continue;

        const userInfo = this.extractUserInfo(authorLink);
        if (!userInfo) continue;

        if (this.isUserWhitelisted(userInfo.userId)) continue;

        if (this.isUserBlocked(userInfo.userId)) {
          video.style.height = '0';
          video.style.overflow = 'hidden';
          video.style.visibility = 'hidden';
        }
      }
    }
  },

  /**
   * 处理频道首页：
   * - 在 yt-flexible-actions-view-model 添加屏蔽切换按钮。
   * - 若频道被屏蔽，隐藏主内容区域并显示占位符。
   */
  processChannelPage() {
    const channelId = this.extractChannelIdFromUrl();
    if (!channelId) return;

    const flexibleActions = document.querySelectorAll('yt-flexible-actions-view-model');
    for (const actionArea of flexibleActions) {
      if (actionArea.dataset.snsBlBtnAdded) continue;
      actionArea.dataset.snsBlBtnAdded = 'true';

      const userInfo = { userId: channelId, username: channelId };

      if (this.isUserWhitelisted(userInfo.userId)) {
        this.addWhitelistIcon(actionArea);
        continue;
      }

      this.addToggleButton(actionArea, userInfo, true);
    }

    if (this.isUserWhitelisted(channelId)) return;

    if (this.isUserBlocked(channelId)) {
      const mainContent = document.querySelector('#content, #page-manager, ytd-browse');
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

        // CSS 隔离隐藏，保留布局
        mainContent.style.height = '0';
        mainContent.style.overflow = 'hidden';
        mainContent.style.visibility = 'hidden';
        mainContent.parentNode.insertBefore(blockedNotice, mainContent);
      }
    }
  },

  /**
   * 用 CSS 视觉隐藏方式隐藏元素，并在其前插入屏蔽占位符。
   * 保留 DOM 结构，防止破坏 YouTube 的 Flex/Grid 布局。
   * @param {HTMLElement} element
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
      element.style.height = '';
      element.style.overflow = '';
      element.style.visibility = '';
      element.dataset.snsBlProcessed = 'shown';
      blockedNotice.remove();

      const headerAuthor = element.querySelector('#header-author');
      if (headerAuthor && !headerAuthor.dataset.snsBlBtnAdded) {
        headerAuthor.dataset.snsBlBtnAdded = 'true';
        this.addToggleButton(headerAuthor, userInfo, true);
      }
    });

    element.style.height = '0';
    element.style.overflow = 'hidden';
    element.style.visibility = 'hidden';
    element.parentNode.insertBefore(blockedNotice, element);
  },

  /**
   * 在容器中添加白名单图标（不可点击，仅作标识）。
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
   * 在容器中添加屏蔽/取消屏蔽切换按钮。
   * 使用 data-sns-bl-i18n-title 属性标记 tooltip 的 i18n key，
   * 便于语言切换时统一刷新。
   * @param {HTMLElement} container
   * @param {{userId: string, username: string}} userInfo
   * @param {boolean} append - true 为 appendChild，false 为 insertBefore(firstChild)
   */
  addToggleButton(container, userInfo, append = false) {
    if (container.querySelector('.sns-bl-btn')) return;

    const button = document.createElement('button');
    button.className = 'sns-bl-btn';
    button.dataset.userId = userInfo.userId;
    button.dataset.username = userInfo.username;

    // 初始化按钮状态（图标 + tooltip）
    this.updateButtonState(button, userInfo.userId);

    button.addEventListener('click', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      await this.handleToggleClick(button, userInfo);
    });

    if (append) {
      container.appendChild(button);
    } else {
      container.insertBefore(button, container.firstChild);
    }
  },

  /**
   * 处理屏蔽/取消屏蔽点击逻辑。
   * - 在自定义黑名单：直接移除。
   * - 在远程黑名单：弹框确认后加入白名单强制解封。
   * - 未屏蔽：添加到黑名单。
   * @param {HTMLElement} button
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
   * 根据屏蔽状态更新按钮图标和 tooltip。
   * 使用 data-sns-bl-i18n-title 属性记录 i18n key，方便语言刷新时统一处理。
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
   * 语言切换后，刷新页面中所有已注入元素的文本内容和 tooltip。
   * 依赖 data-sns-bl-i18n 和 data-sns-bl-i18n-title 属性定位目标元素。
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

  /**
   * 从当前 URL 中提取频道 ID（@handle、/channel/ID 或 /c/name 格式）。
   * @returns {string|null}
   */
  extractChannelIdFromUrl() {
    const url = window.location.href;
    const handleMatch = url.match(/\/(@[^\/]+)/);
    if (handleMatch) return handleMatch[1];
    const channelMatch = url.match(/\/channel\/([^\/]+)/);
    if (channelMatch) return channelMatch[1];
    const cMatch = url.match(/\/c\/([^\/]+)/);
    if (cMatch) return cMatch[1];
    return null;
  },

  /**
   * 从链接元素中提取用户信息（userId 为频道 handle/ID，username 为显示名）。
   * @param {HTMLElement} linkElement
   * @returns {{userId: string, username: string} | null}
   */
  extractUserInfo(linkElement) {
    if (!linkElement) return null;
    const href = linkElement.href || '';
    const username = linkElement.textContent?.trim() || '';
    if (!href) return null;

    let userId = null;
    const handleMatch = href.match(/\/(@[^\/\?]+)/);
    if (handleMatch) userId = handleMatch[1];
    const channelMatch = href.match(/\/channel\/([^\/\?]+)/);
    if (channelMatch) userId = channelMatch[1];
    const userMatch = href.match(/\/user\/([^\/\?]+)/);
    if (userMatch) userId = userMatch[1];

    if (!userId) return null;
    return { userId, username };
  }
};

// 等待 DOM 就绪后初始化
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => YouTubeHandler.init());
} else {
  YouTubeHandler.init();
}
