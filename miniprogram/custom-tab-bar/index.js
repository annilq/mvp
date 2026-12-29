Component({
  data: {
    selected: 0,
    list: [
      { path: '/pages/index/index', text: '我的战绩' },
      { path: '/pages/evaluations/evaluations', text: '排行' },
      { path: '/pages/venue-explore/venue-explore', text: '球场' }
    ]
  },
  methods: {
    onTap(e) {
      const d = e.currentTarget.dataset;
      const idx = Number(d.index);
      if (idx === this.data.selected) return;
      wx.switchTab({ url: d.path });
    }
  }
});
