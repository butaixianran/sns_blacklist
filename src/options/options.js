/**
 * SNS Blacklist - 选项页面脚本
 */

const OptionsPage = {
  editingUrl: null,

  async init() {
    await StorageManager.init();
    await i18n_sns_bl.init();
    await this.applyLanguage();
    this.bindEvents();
    await this.loadAllData();
    console.log('Options page initialized');
  },

  async applyLanguage() {
    const language = await StorageManager.getLanguage();
    document.getElementById('languageSelect').value = language;
    
    const i18nElements = document.querySelectorAll('[data-i18n]');
    i18nElements.forEach(el => {
      const key = el.getAttribute('data-i18n');
      const message = i18n_sns_bl.getMessage(key);
      if (message) el.textContent = message;
    });
    
    const placeholderElements = document.querySelectorAll('[data-i18n-placeholder]');
    placeholderElements.forEach(el => {
      const key = el.getAttribute('data-i18n-placeholder');
      const message = i18n_sns_bl.getMessage(key);
      if (message) el.placeholder = message;
    });
  },

  bindEvents() {
    const navItems = document.querySelectorAll('.nav-item');
    navItems.forEach(item => {
      item.addEventListener('click', (e) => {
        const page = e.target.getAttribute('data-page');
        this.switchPage(page);
        navItems.forEach(nav => nav.classList.remove('active'));
        e.target.classList.add('active');
      });
    });

    document.getElementById('menuToggle').addEventListener('click', () => {
      document.getElementById('sidebar').classList.toggle('collapsed');
    });

    document.getElementById('languageSelect').addEventListener('change', async (e) => {
      const newLang = e.target.value;
      await StorageManager.setLanguage(newLang);
      // 直接强制重载新语言包（forceReload 会忽略缓存判断），
      // 必须 await 完成后再调用 applyLanguage，否则 getMessage 仍返回旧语言文本
      await i18n_sns_bl.forceReload(newLang);
      await this.applyLanguage();
      await this.loadAllData();
    });

    document.getElementById('addRemoteUrl').addEventListener('click', () => {
      this.addRemoteUrl();
    });

    document.getElementById('remoteUrlInput').addEventListener('keypress', (e) => {
      if (e.key === 'Enter') this.addRemoteUrl();
    });

    document.getElementById('exportBtn').addEventListener('click', () => {
      this.exportData();
    });

    document.getElementById('importBtn').addEventListener('click', () => {
      document.getElementById('importFile').click();
    });

    document.getElementById('importFile').addEventListener('change', (e) => {
      if (e.target.files.length > 0) {
        this.importData(e.target.files[0]);
        e.target.value = '';
      }
    });

    document.getElementById('editCancel').addEventListener('click', () => {
      this.closeEditModal();
    });

    document.getElementById('editSave').addEventListener('click', () => {
      this.saveEditModal();
    });

    document.getElementById('editModal').addEventListener('click', (e) => {
      if (e.target.id === 'editModal') this.closeEditModal();
    });
  },

  switchPage(page) {
    const pages = document.querySelectorAll('.page');
    pages.forEach(p => p.classList.remove('active'));
    const targetPage = document.getElementById(`page-${page}`);
    if (targetPage) targetPage.classList.add('active');
  },

  async loadAllData() {
    await this.loadBlacklistTable('youtube');
    await this.loadBlacklistTable('twitter');

    await this.loadWhitelistTable('youtube');
    await this.loadWhitelistTable('twitter');
    
    await this.loadRemoteUrls();
  },

  async loadBlacklistTable(site) {
    const blacklist = await StorageManager.getBlacklist();
    const siteList = blacklist[site] || [];
    const tbody = document.getElementById(`${site}TableBody`);
    const emptyMsg = document.getElementById(`${site}Empty`);
    
    tbody.innerHTML = '';
    
    if (siteList.length === 0) {
      emptyMsg.classList.add('visible');
      return;
    }
    
    emptyMsg.classList.remove('visible');
    
    siteList.forEach(item => {
      const row = document.createElement('tr');
      row.innerHTML = `
        <td>${this.escapeHtml(item.username)}</td>
        <td>${this.escapeHtml(item.userId)}</td>
        <td>
          <button class="icon-btn-small delete" title="${i18n_sns_bl.getMessage('delete')}">
            <span class="material-icons">delete</span>
          </button>
        </td>
      `;
      
      const deleteBtn = row.querySelector('.delete');
      deleteBtn.addEventListener('click', async () => {
        if (confirm(i18n_sns_bl.getMessage('confirmDelete'))) {
          await StorageManager.removeFromBlacklist(site, item.userId);
          await this.loadBlacklistTable(site);
        }
      });
      
      tbody.appendChild(row);
    });
  },

  async loadWhitelistTable(site) {
    const whitelist = await StorageManager.getWhitelist();
    const siteList = whitelist[site] || [];
    const tbody = document.getElementById(`${site}WhitelistTableBody`);
    const emptyMsg = document.getElementById(`${site}WhitelistEmpty`);
    
    tbody.innerHTML = '';
    
    if (siteList.length === 0) {
      emptyMsg.classList.add('visible');
      return;
    }
    
    emptyMsg.classList.remove('visible');
    
    siteList.forEach(item => {
      const row = document.createElement('tr');
      row.innerHTML = `
        <td>${this.escapeHtml(item.username)}</td>
        <td>${this.escapeHtml(item.userId)}</td>
        <td>
          <button class="icon-btn-small delete" title="${i18n_sns_bl.getMessage('delete')}">
            <span class="material-icons">delete</span>
          </button>
        </td>
      `;
      
      const deleteBtn = row.querySelector('.delete');
      deleteBtn.addEventListener('click', async () => {
        if (confirm(i18n_sns_bl.getMessage('confirmDelete'))) {
          await StorageManager.removeFromWhitelist(site, item.userId);
          await this.loadWhitelistTable(site);
        }
      });
      
      tbody.appendChild(row);
    });
  },

  async loadRemoteUrls() {
    const urls = await StorageManager.getRemoteBlacklistUrls();
    const tbody = document.getElementById('remoteTableBody');
    const emptyMsg = document.getElementById('remoteEmpty');
    
    tbody.innerHTML = '';
    
    if (urls.length === 0) {
      emptyMsg.classList.add('visible');
      return;
    }
    
    emptyMsg.classList.remove('visible');
    
    urls.forEach(url => {
      const row = document.createElement('tr');
      row.innerHTML = `
        <td>${this.escapeHtml(url)}</td>
        <td>
          <button class="icon-btn-small edit" title="${i18n_sns_bl.getMessage('edit')}">
            <span class="material-icons">edit</span>
          </button>
          <button class="icon-btn-small delete" title="${i18n_sns_bl.getMessage('delete')}">
            <span class="material-icons">delete</span>
          </button>
        </td>
      `;
      
      const editBtn = row.querySelector('.edit');
      editBtn.addEventListener('click', () => {
        this.openEditModal(url);
      });
      
      const deleteBtn = row.querySelector('.delete');
      deleteBtn.addEventListener('click', async () => {
        if (confirm(i18n_sns_bl.getMessage('confirmDelete'))) {
          await StorageManager.removeRemoteBlacklistUrl(url);
          await this.loadRemoteUrls();
        }
      });
      
      tbody.appendChild(row);
    });
  },

  async addRemoteUrl() {
    const input = document.getElementById('remoteUrlInput');
    const url = input.value.trim();
    
    if (!url) return;
    
    if (!this.isValidJsonUrl(url)) {
      alert(i18n_sns_bl.getMessage('invalidUrl'));
      return;
    }
    
    const success = await StorageManager.addRemoteBlacklistUrl(url);
    if (success) {
      input.value = '';
      await this.loadRemoteUrls();
      try {
        await chrome.runtime.sendMessage({ action: 'refreshRemoteBlacklists' });
      } catch (error) {
        console.error('Error refreshing remote blacklists:', error);
      }
    } else {
      alert('URL already exists');
    }
  },

  isValidJsonUrl(url) {
    try {
      const urlObj = new URL(url);
      return urlObj.pathname.endsWith('.json') || url.includes('.json');
    } catch (e) {
      return false;
    }
  },

  openEditModal(url) {
    this.editingUrl = url;
    document.getElementById('editInput').value = url;
    document.getElementById('editModal').classList.add('visible');
  },

  closeEditModal() {
    this.editingUrl = null;
    document.getElementById('editModal').classList.remove('visible');
  },

  async saveEditModal() {
    if (!this.editingUrl) return;
    
    const newUrl = document.getElementById('editInput').value.trim();
    
    if (!newUrl) {
      alert('URL cannot be empty');
      return;
    }
    
    if (!this.isValidJsonUrl(newUrl)) {
      alert(i18n_sns_bl.getMessage('invalidUrl'));
      return;
    }
    
    const success = await StorageManager.updateRemoteBlacklistUrl(this.editingUrl, newUrl);
    if (success) {
      this.closeEditModal();
      await this.loadRemoteUrls();
      try {
        await chrome.runtime.sendMessage({ action: 'refreshRemoteBlacklists' });
      } catch (error) {
        console.error('Error refreshing remote blacklists:', error);
      }
    } else {
      alert('Failed to update URL');
    }
  },

  async exportData() {
    const options = {
      siteBlacklist: document.getElementById('exportSiteBlacklist').checked,
      siteWhitelist: document.getElementById('exportSiteWhitelist').checked,
      remoteList: document.getElementById('exportRemoteList').checked,
      settings: document.getElementById('exportSettings').checked
    };
    
    const data = await StorageManager.exportData(options);
    
    const now = new Date();
    const filename = `sns-blacklist-${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}-${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}.json`;
    
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    
    URL.revokeObjectURL(url);
  },

  async importData(file) {
    const options = {
      siteBlacklist: document.getElementById('importSiteBlacklist').checked,
      siteWhitelist: document.getElementById('importSiteWhitelist').checked,
      remoteList: document.getElementById('importRemoteList').checked,
      settings: document.getElementById('importSettings').checked
    };
    
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      
      const success = await StorageManager.importData(data, options);
      if (success) {
        await this.loadAllData();
        
        if (options.settings && data.settings) {
          await this.applyLanguage();
        }
        
        if (options.remoteList && data.remoteBlacklistUrls) {
          try {
            await chrome.runtime.sendMessage({ action: 'refreshRemoteBlacklists' });
          } catch (error) {
            console.error('Error refreshing remote blacklists:', error);
          }
        }
        
        alert('Import successful');
        // 自动刷新选项页，以确保所有导入的数据正确渲染
        try {
          window.location.reload();
        } catch (e) {
          // ignore
        }
      } else {
        alert('Import failed');
      }
    } catch (error) {
      console.error('Error importing data:', error);
      alert('Invalid JSON file');
    }
  },

  escapeHtml(text) {
    if (!text) return '';
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }
};

document.addEventListener('DOMContentLoaded', () => {
  OptionsPage.init();
});