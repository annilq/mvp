const api = require('../../utils/api');

function nameOf(id, playerMap) { return api.label(id, playerMap); }

Page({
  data: {
    sessionId: '', session: null, matchesView: [], teamsView: [], pendingView: [],
    notSignedView: [], playerMap: {}, me: '', isCreator: false, myCaptainTeam: '',
    nextCaptainTeam: '', allCaptainsSet: false, currentPicker: '', canGenerate: false, error: ''
  },

  onLoad(options) {
    this.setData({ sessionId: options.id });
    this.ensureMe().then(() => this.refresh());
  },

  ensureMe() {
    return wx.cloud.callFunction({ name: 'login' }).then(res => {
      const r = res.result || {};
      if (!r.openid || !r.player) return;
      getApp().globalData.openid = r.openid;
      getApp().globalData.playerId = r.player._id;
      this.setData({ me: r.player._id });
    });
  },

  refresh() {
    return api.call('getSession', { sessionId: this.data.sessionId }).then(r => {
      const s = r.session, pm = r.playerMap || {}, me = this.data.me;
      const isCreator = s.creatorOpenid === getApp().globalData.openid;
      const keys = Object.keys(s.teams);
      const size = Number(s.teamSize) || 4;
      const myCaptainTeam = keys.find(t => s.captains[t] === me) || '';
      const nextCaptainTeam = keys.find(t => !s.captains[t]) || '';
      const allCaptainsSet = !nextCaptainTeam;
      const assigned = keys.reduce((a, t) => a.concat(s.teams[t]), []);
      const pending = s.signed.filter(id => assigned.indexOf(id) < 0);
      const picker = r.currentPicker || '';
      const addTargets = keys.filter(t => s.teams[t].length < size &&
        (s.assignMode === 'self' || (s.captains[t] && t === picker)));

      const teamsView = keys.map(t => ({
        key: t,
        capName: s.captains[t] ? nameOf(s.captains[t], pm) : '',
        canRemoveCaptain: isCreator && s.assignMode === 'captain' && !!s.captains[t],
        members: s.teams[t].map(id => ({
          id, name: nameOf(id, pm), isCaptain: s.captains[t] === id,
          canLeave: s.assignMode === 'self' && id === me,
          canCaptainRemove: s.assignMode === 'captain' && myCaptainTeam === t && id !== me
        }))
      }));

      let pendingView = [];
      if (s.assignMode === 'self') {
        pendingView = pending.map(id => ({
          id, name: nameOf(id, pm), kind: 'self', teams: keys, addTargets, isMe: id === me
        }));
      } else if (isCreator) {
        pendingView = pending.map(id => ({
          id, name: nameOf(id, pm), kind: 'appoint', canAppoint: !!nextCaptainTeam, addTargets
        }));
      } else if (myCaptainTeam) {
        pendingView = allCaptainsSet ? pending.map(id => ({
          id, name: nameOf(id, pm), kind: 'pick', team: myCaptainTeam,
          canPick: myCaptainTeam === r.currentPicker
        })) : [];
      }

      const notSignedView = s.assignMode === 'captain' && s.signed.indexOf(me) < 0
        ? [{ id: me, name: nameOf(me, pm) }] : [];

      const matchesView = (r.matches || []).map(m => {
        const sum = t => Object.keys(m.parts).reduce((v, id) => m.parts[id].team === t ? v + m.parts[id].points : v, 0);
        return {
          _id: m._id, title: m.a + ' 队 vs ' + m.b + ' 队',
          scoreText: m.winner ? sum(m.a) + ' : ' + sum(m.b) : '未开始',
          winnerText: m.winner ? m.winner + ' 队胜' : ''
        };
      });

      this.setData({
        session: s, playerMap: pm, matchesView, teamsView, pendingView, notSignedView,
        isCreator, myCaptainTeam, nextCaptainTeam, allCaptainsSet,
        currentPicker: picker, suggestedTeamCount: r.suggestedTeamCount || 0, teamSize: size,
        canGenerate: isCreator && keys.length >= 2,
        error: ''
      });
    }).catch(e => this.setData({ error: e.message }));
  },

  run(action, data) {
    wx.showLoading({ title: '处理中' });
    return api.call(action, Object.assign({ sessionId: this.data.sessionId }, data || {}))
      .then(() => { wx.hideLoading(); return this.refresh(); })
      .catch(e => { wx.hideLoading(); wx.showToast({ title: e.message, icon: 'none' }); });
  },

  onJoinSession() { this.run('joinSession'); },
  onJoinTeam(e) { this.run('joinTeam', { team: e.currentTarget.dataset.team }); },
  onLeaveTeam(e) { this.run('leaveTeam', { team: e.currentTarget.dataset.team }); },
  onAppoint(e) { this.run('appointCaptain', { playerId: e.currentTarget.dataset.id }); },
  onCreateTeamsByCount() { this.run('createTeamsByCount'); },
  onCreateTeam() { this.run('createTeam'); },
  onAddMember(e) {
    const d = e.currentTarget.dataset;
    this.run('addTeamMember', { playerId: d.id, team: d.team });
  },
  onRemoveCaptain(e) { this.run('removeCaptain', { team: e.currentTarget.dataset.team }); },
  onCaptainPick(e) { this.run('captainPick', { playerId: e.currentTarget.dataset.id }); },
  onCaptainRemove(e) { this.run('captainRemove', { playerId: e.currentTarget.dataset.id }); },
  onGenerate() { this.run('generateMatches'); },
  onAddManual() {
    wx.showActionSheet({
      itemList: ['A vs B', 'A vs C', 'A vs D', 'B vs C', 'B vs D', 'C vs D'],
      success: res => {
        const pairs = [['A','B'],['A','C'],['A','D'],['B','C'],['B','D'],['C','D']];
        const p = pairs[res.tapIndex];
        if (p) this.run('addManualMatch', { a: p[0], b: p[1] });
      }
    });
  },
  onShareAppMessage() {
    return {
      title: '来加入这场篮球约球',
      path: '/pages/session/session?id=' + this.data.sessionId
    };
  },
  onOpenMatch(e) {
    wx.navigateTo({ url: '/pages/match/match?id=' + e.currentTarget.dataset.id + (this.data.isCreator ? '&creator=1' : '') });
  }
});
