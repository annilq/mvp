const privacy = require('../../utils/privacy');

Component({
  data: {
    show: false,
    agreed: false,
    exiting: false,
    exitFailed: false
  },

  lifetimes: {
    attached() {
      this.syncVisibility();
    }
  },

  pageLifetimes: {
    show() {
      this.syncVisibility();
    }
  },

  methods: {
    noop() {},

    syncVisibility() {
      if (privacy.hasAccepted()) {
        if (this.data.show || this.data.agreed || this.data.exitFailed) {
          this.setData({ show: false, agreed: false, exitFailed: false });
        }
        return;
      }
      if (!this.data.show) this.setData({ show: true });
    },

    onToggle() {
      if (this.data.exiting) return;
      this.setData({ agreed: !this.data.agreed, exitFailed: false });
    },

    onConfirm() {
      if (this.data.exiting || !this.data.agreed) return;
      try {
        privacy.accept();
      } catch (e) {
        wx.showToast({ title: '无法保存确认状态，请稍后重试', icon: 'none' });
        return;
      }
      this.setData({ show: false, agreed: false, exitFailed: false });
      this.triggerEvent('accepted');
    },

    onDecline() {
      if (this.data.exiting) return;
      this.setData({ exiting: true, exitFailed: false });
      const failed = () => this.setData({ exiting: false, exitFailed: true });
      if (typeof wx.exitMiniProgram !== 'function') {
        failed();
        return;
      }
      wx.exitMiniProgram({ fail: failed });
    }
  }
});
