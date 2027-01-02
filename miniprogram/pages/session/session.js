const api = require('../../utils/api');
const poster = require('../../utils/poster');
const realtime = require('../../utils/realtime');
const meta = require('../../utils/session-meta');

function nameOf(id, playerMap) { return api.label(id, playerMap); }
const TONES = ['a', 'b', 'c', 'd'];

function buildVenueCard(venue) {
  if (!venue) return null;
  const loc = venue.location || {};
  const latitude = loc.latitude;
  const longitude = loc.longitude;
  return {
    _id: venue._id,
    name: venue.name || '',
    address: loc.address || '',
    entranceNote: venue.entranceNote || '',
    operatorContact: venue.operatorContact || '',
    contactPhone: venue.contactPhone || '',
    contactWechat: venue.contactWechat || '',
    latitude,
    longitude,
    canNavigate: typeof latitude === 'number' && typeof longitude === 'number'
  };
}

Page({
  data: {
    sessionId: '', session: null, matchesView: [], teamsView: [], pendingView: [],
    notSignedView: [], playerMap: {}, me: '', isCreator: false, myCaptainTeam: '',
    nextCaptainTeam: '', allCaptainsSet: false, currentPicker: '', canDelete: false, deleting: false, deleteOpen: false, canGenerate: false, error: '',
    canLeaveSession: false, leaving: false,
    formatModal: false, format: 'round_robin', advanceCount: 2, advanceOptions: [1, 2, 3, 4], generating: false,
    standingsView: [], championText: '', canKnockout: false, knockoutButtonText: '', loading: true,
    snakeView: [], assignSheetOpen: false, assignTarget: null, teamChoices: [],
    canEditDetails: false, setupLocked: false, canEditSetup: false,
    assignModeOptions: meta.ASSIGN_MODE_OPTIONS, sizeOptions: meta.TEAM_SIZE_OPTIONS,
    metaLine: '', editModal: false, gone: false,
    venueCard: null,
    metaDraft: { date: '', clock: '19:00', location: '', assignMode: 'captain', teamSize: 4,
      venueMode: 'manual', venueId: '', venueName: '', venues: [], venueNames: [], venueIndex: 0 }
  },

  onLoad(options) {
    this.setData({ sessionId: options.id });
    this._shownOnce = false;
    this._autoJoinTried = false;
    return this.ensureMe()
      .then(() => this.refresh())
      .then(() => this.autoJoinShared())
      .catch(e => {
        this.setData({ loading: false, error: e.message || '获取身份失败，请重试' });
      });
  },

  // 打开分享的球局时自动加入报名名单；只在进入页面时尝试一次，退出球局后轮询不会再次加入。
  autoJoinShared() {
    if (this._autoJoinTried || !this.data.me || this.data.gone || this.data.error) return Promise.resolve();
    if (!this.data.notSignedView.length) return Promise.resolve();
    this._autoJoinTried = true;
    return api.call('joinSession', { sessionId: this.data.sessionId })
      .then(() => this.refresh())
      .catch(() => {});
  },

  onShow() {
    if (this.data.sessionId && !this.data.gone) {
      if (this._shownOnce) this.refresh();
      this._shownOnce = true;
      realtime.start(this, () => this.refresh(), { immediate: false });
    }
  },

  onHide() { realtime.stop(this); },
  onUnload() { realtime.stop(this); },

  onPullDownRefresh() {
    this.refresh().then(() => wx.stopPullDownRefresh(), () => wx.stopPullDownRefresh());
  },

  onRefresh() { if (this.data.gone) return; realtime.markActivity(this); this.refresh(); },
  onBackHome() { wx.switchTab({ url: '/pages/index/index' }); },
  onOpenDelete() {
    if (!this.data.canDelete || this.data.deleting) return;
    this.setData({ deleteOpen: true });
  },
  onRetry() {
    if (this.data.gone) return;
    this.setData({ error: '', loading: true }, () => {
      if (!this.data.me) this.ensureMe().then(() => this.refresh()).catch(e => {
        this.setData({ loading: false, error: e.message || '获取身份失败，请重试' });
      });
      else this.refresh();
    });
  },

  ensureMe() {
    return api.login().then(r => {
      if (!r.openid || !r.player) return;
      getApp().globalData.openid = r.openid;
      getApp().globalData.playerId = r.player._id;
      this.setData({ me: r.player._id });
    });
  },

  refresh() {
    if (this.data.deleting) return Promise.resolve();
    if (this.data.gone) return Promise.resolve();
    this._sessionId = this.data.sessionId;
    return api.call('getSession', { sessionId: this.data.sessionId }).then(r => {
      if (this.data.deleting || r.session._id !== this.data.sessionId) return;
      const s = r.session, pm = r.playerMap || {}, me = this.data.me;
      this.renderSession(r, s, pm, me);
    }).catch(e => {
      if (e.code === 'NOT_FOUND') {
        if (!this.data.deleting) {
          realtime.stop(this);
          this.setData({ loading: false, gone: true, error: '该球局已不存在或已被删除，请返回首页' });
        }
        return;
      }
      this.setData({ loading: false, error: e.message });
    });
  },

  renderSession(r, s, pm, me) {
      if (!r || !s || !pm) return;
      this._sessionResponse = r;
      const previous = this.data.playerMap || {};
      for (const id of Object.keys(pm)) {
        const raw = pm[id] && pm[id].avatarUrl;
        if (raw && raw.indexOf('cloud://') === 0) {
          const cached = api.cachedAvatar(raw);
          if (cached) {
            pm[id] = Object.assign({}, pm[id], { avatarUrl: cached, avatarFileId: raw });
            continue;
          }
          if (previous[id] && previous[id].avatarFileId === raw && previous[id].avatarUrl.indexOf('cloud://') !== 0) {
            pm[id] = Object.assign({}, pm[id], { avatarUrl: previous[id].avatarUrl, avatarFileId: raw });
            continue;
          }
          api.avatarUrl(raw).then(url => {
            if (this._sessionId !== this.data.sessionId || !this._sessionResponse || !this._sessionResponse.playerMap
              || this.data.deleting) return;
            const playerMap = this._sessionResponse.playerMap;
            const p = playerMap[id];
            if (!p || p.avatarUrl !== raw) return;
            const nextMap = Object.assign({}, playerMap);
            if (url) nextMap[id] = Object.assign({}, p, { avatarUrl: url });
            nextMap[id].avatarFileId = raw;
            this._avatarFileIds = Object.assign({}, this._avatarFileIds, { [id]: raw });
            this._sessionResponse.playerMap = nextMap;
            this.renderSession(this._sessionResponse, this._sessionResponse.session, nextMap, me);
          });
        }
      }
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

      const teamsView = keys.map((t, idx) => ({
        key: t,
        tone: TONES[idx % TONES.length],
        isPicking: s.assignMode === 'captain' && allCaptainsSet && t === picker,
        capName: s.captains[t] ? nameOf(s.captains[t], pm) : '',
        canRemoveCaptain: isCreator && s.assignMode === 'captain' && !!s.captains[t],
        members: s.teams[t].map(id => {
          const canLeave = s.assignMode === 'self' && id === me;
          const canCaptainRemove = s.assignMode === 'captain' && myCaptainTeam === t && id !== me;
          const nm = nameOf(id, pm);
          const raw = pm[id] && pm[id].avatarFileId || (pm[id] && pm[id].avatarUrl);
          const url = raw && raw.indexOf('cloud://') === 0 ? api.cachedAvatar(raw) : raw;
          return {
            id, name: nm, isCaptain: s.captains[t] === id,
            initial: nm.slice(0, 1),
            avatarKey: 'avatar-' + encodeURIComponent(id + ':' + (raw || '')),
            avatarUrl: url || '',
            canLeave, canCaptainRemove, removable: canLeave || canCaptainRemove,
            act: canLeave ? 'leave' : (canCaptainRemove ? 'captainRemove' : ''),
            ariaLabel: canLeave ? ('退出 ' + t + ' 队：' + nm)
              : (canCaptainRemove ? ('将 ' + nm + ' 移回报名名单') : (nm + '，' + t + ' 队成员'))
          };
        })
      }));

      const activeKeys = keys.filter(t => s.teams[t].length < size);
      const snakeKeys = activeKeys.concat(activeKeys.slice().reverse());
      const activeIdx = snakeKeys.indexOf(picker);
      const snakeView = snakeKeys.map((t, idx) => ({
        idx, team: t, active: activeIdx >= 0 ? idx === activeIdx : (idx === 0 && !picker)
      }));
      const teamChoices = keys.map((t, idx) => ({
        key: t, tone: TONES[idx % TONES.length],
        count: s.teams[t].length, size,
        full: s.teams[t].length >= size
      }));

      let pendingView = [];
      if (s.assignMode === 'self') {
        pendingView = pending.map(id => this.pendingItem(id, pm, {
          kind: 'self', canAssign: id === me || isCreator,
          isMe: id === me, canManageOthers: isCreator && id !== me
        }));
      } else if (isCreator) {
        pendingView = pending.map(id => this.pendingItem(id, pm, {
          kind: 'appoint', canAppoint: !!nextCaptainTeam, addTargets
        }));
      } else if (myCaptainTeam) {
        pendingView = allCaptainsSet ? pending.map(id => this.pendingItem(id, pm, {
          kind: 'pick', team: myCaptainTeam,
          canPick: myCaptainTeam === r.currentPicker
        })) : [];
      }

      const notSignedView = s.signed.indexOf(me) < 0 ? [this.pendingItem(me, pm, {})] : [];

      const matchesView = (r.matches || []).map(m => {
        const sum = t => Object.keys(m.parts).reduce((v, id) => m.parts[id].team === t ? v + m.parts[id].points : v, 0);
        const sa = sum(m.a), sb = sum(m.b);
        const status = m.ended ? '已结束' : (m.startedAt ? '进行中' : '未开始');
        const stageLabel = m.stage === 'knockout'
          ? '淘汰赛 第' + m.round + '轮'
          : (m.group ? m.group + ' 半区赛' : '单循环');
        const scoreText = m.ended || m.startedAt ? sa + ' : ' + sb : '未开始';
        const resultText = m.ended && m.winner ? m.winner + ' 队胜 · ' + sa + ' : ' + sb : '';
        const scorers = m.ended ? Object.keys(m.parts)
          .filter(id => m.parts[id].points > 0)
          .sort((x, y) => m.parts[y].points - m.parts[x].points)
          .map(id => nameOf(id, pm) + ' ' + m.parts[id].points + '分').join(' · ') : '';
        return {
          _id: m._id, title: m.a + ' 队 vs ' + m.b + ' 队',
          scoreText, statusText: status, ended: !!m.ended, live: !!m.startedAt && !m.ended,
          stageLabel,
          resultText, scorers,
          winnerText: m.winner ? m.winner + ' 队胜' : ''
        };
      });
      const liveMatches = matchesView.filter(m => m.live);
      const endedMatches = matchesView.slice().filter(m => m.ended).reverse();
      const pendingMatches = matchesView.filter(m => !m.live && !m.ended);

      const standingsView = r.standings ? ['G1', 'G2'].map(g => ({
        group: g,
        rows: r.standings[g].map((t, i) => {
          const st = (r.matches || []).reduce((acc, m) => {
            if (m.stage !== 'group' || !m.ended) return acc;
            const pts = Object.keys(m.parts).reduce((v, id) => m.parts[id].team === t ? v + m.parts[id].points : v, 0);
            if (m.a === t || m.b === t) acc.games += 1;
            if (m.a === t) acc.points += pts;
            if (m.b === t) acc.against += pts;
            if (m.winner === t) acc.wins += 1;
            return acc;
          }, { wins: 0, games: 0, points: 0, against: 0 });
          return { rank: i + 1, team: t, wins: st.wins, games: st.games,
                   winRate: st.games ? Math.round(st.wins / st.games * 100) : 0,
                   diff: st.points - st.against,
                   qualified: i < (Number(s.advanceCount) || 2) };
        })
      })) : [];

      const groupMatches = (r.matches || []).filter(m => m.stage === 'group');
      const koMatches = (r.matches || []).filter(m => m.stage === 'knockout');
      const groupDone = groupMatches.length > 0 && groupMatches.every(m => m.ended);
      const koDone = (s.knockoutRound || 0) > 0 &&
        koMatches.filter(m => m.round === s.knockoutRound).every(m => m.ended);
      const canKnockout = isCreator && s.format === 'groups_knockout' &&
        (s.knockoutRound ? (koDone && !r.champion) : groupDone);
      const maxAdvance = Math.max(1, Math.floor(keys.length / 2));
      const scheduled = [];
      (r.matches || []).forEach(m => { [m.a, m.b].forEach(t => { if (scheduled.indexOf(t) < 0) scheduled.push(t); }); });
      const newTeamCount = keys.filter(t => scheduled.indexOf(t) < 0).length;
      const koStarted = s.format === 'groups_knockout' && !!s.knockoutRound;
      const hasMatches = (r.matches || []).length > 0;

      const payload = {
        session: s, playerMap: pm, matchesView, liveMatches, endedMatches, pendingMatches, teamsView, pendingView, notSignedView,
        snakeView, teamChoices,
        isCreator, canEditDetails: isCreator, setupLocked: !!r.setupLocked,
        canEditSetup: isCreator && !r.setupLocked, metaLine: meta.formatSessionLine(s),
        venueCard: buildVenueCard(r.venue),
        myCaptainTeam, nextCaptainTeam, allCaptainsSet,
        currentPicker: picker || '', suggestedTeamCount: r.suggestedTeamCount || 0, teamSize: size,
        canDelete: isCreator && !hasMatches && !(s.matchIds || []).length && !keys.some(t => (s.teams[t] || []).length),
        canLeaveSession: !isCreator && s.signed.indexOf(me) >= 0,
        leaving: this.data.leaving,
        deleting: this.data.deleting, deleteOpen: this.data.deleteOpen,
        generating: this.data.generating,
        canGenerate: isCreator && keys.length >= 2 && !hasMatches,
        scheduleLocked: (r.matches || []).some(m => m.ended || m.startedAt),
        canAppend: isCreator && hasMatches && newTeamCount > 0 && !koStarted,
        newTeamCount,
        appendBlocked: isCreator && hasMatches && newTeamCount > 0 && koStarted,
        format: s.format || 'round_robin', advanceCount: s.advanceCount || 2,
        canGroupsKnockout: keys.length >= 4,
        advanceOptions: Array.from({ length: maxAdvance }, (_, i) => i + 1),
        standingsView, championText: r.champion ? r.champion + ' 队冠军' : '',
        canKnockout, knockoutButtonText: s.knockoutRound ? '生成下一轮' : '生成淘汰赛',
        allEnded: hasMatches && (r.matches || []).every(m => m.ended),
        error: '', loading: false
      };
      const sig = JSON.stringify(payload);
      if (sig !== this._lastSig) { this._lastSig = sig; this.setData(payload); }
      else if (this.data.error) this.setData({ error: '' });
  },

  pendingItem(id, playerMap, extra) {
    const player = playerMap[id] || {};
    const name = nameOf(id, playerMap);
    const raw = player.avatarFileId || player.avatarUrl || '';
    const url = raw.indexOf('cloud://') === 0 ? api.cachedAvatar(raw) : raw;
    return Object.assign({
      id, name, initial: name.slice(0, 1), avatarKey: 'avatar-' + encodeURIComponent(id + ':' + raw),
      avatarUrl: url
    }, extra);
  },

  run(action, data) {
    realtime.markActivity(this);
    wx.showLoading({ title: '处理中' });
    return api.call(action, Object.assign({ sessionId: this.data.sessionId }, data || {}))
      .then(() => { wx.hideLoading(); return this.refresh(); })
      .catch(e => { wx.hideLoading(); wx.showToast({ title: e.message, icon: 'none' }); });
  },

  onCloseDelete() { if (!this.data.deleting) this.setData({ deleteOpen: false }); },
  onConfirmDelete() { return this.deleteCurrentSession(); },

  deleteCurrentSession() {
    if (!this.data.canDelete || this.data.deleting) return;
    if (this.data.gone) return;
    // 删除期间不再应用在途的轮询结果，防止旧数据重新启用删除按钮。
    realtime.stop(this);
    this.setData({ deleting: true, canDelete: false });
    wx.showLoading({ title: '删除中', mask: true });
    return api.call('deleteSession', { sessionId: this.data.sessionId }).then(() => {
      wx.hideLoading();
      this.setData({ deleting: false, deleteOpen: false });
      wx.showToast({ title: '球局已删除', icon: 'success' });
      wx.navigateBack();
    }).catch(e => {
      wx.hideLoading();
      this.setData({ deleting: false, deleteOpen: false });
      wx.showToast({ title: e.message, icon: 'none' });
      if (e.code === 'NOT_FOUND') return;
      return this.refresh().then(() => {
        if (!this.data.gone && typeof this._realtimeStop === 'function' && this._shownOnce) {
          realtime.start(this, () => this.refresh(), { immediate: false });
        }
      });
    });
  },

  onJoinSession() {
    if (this.data.session && this.data.session.assignMode === 'self') {
      const me = this.data.notSignedView[0];
      if (me) this.setData({ assignTarget: Object.assign({}, me, { isMe: true }), assignSheetOpen: true });
      return;
    }
    this.run('joinSession');
  },
  onLeaveSession() {
    if (!this.data.canLeaveSession || this.data.leaving) return;
    wx.showModal({
      title: '退出球局',
      content: '退出后会从本次球局的报名名单和队伍中移除，确定退出吗？',
      confirmText: '退出',
      cancelText: '再想想',
      success: res => { if (res.confirm) this.leaveCurrentSession(); }
    });
  },
  leaveCurrentSession() {
    if (!this.data.canLeaveSession || this.data.leaving) return Promise.resolve();
    realtime.stop(this);
    this.setData({ leaving: true });
    wx.showLoading({ title: '退出中', mask: true });
    return api.call('leaveSession', { sessionId: this.data.sessionId }).then(() => {
      wx.hideLoading();
      this._autoJoinTried = true;
      this.setData({ leaving: false, canLeaveSession: false });
      wx.showToast({ title: '已退出球局', icon: 'success' });
      const pages = typeof getCurrentPages === 'function' ? getCurrentPages() : [];
      if (pages.length > 1) wx.navigateBack();
      else wx.switchTab({ url: '/pages/index/index' });
    }).catch(e => {
      wx.hideLoading();
      this.setData({ leaving: false });
      wx.showToast({ title: e.message || '退出失败，请稍后重试', icon: 'none' });
      return this.refresh().then(() => {
        if (!this.data.gone && typeof this._realtimeStop === 'function' && this._shownOnce) {
          realtime.start(this, () => this.refresh(), { immediate: false });
        }
      });
    });
  },
  onJoinTeam(e) { this.run('joinTeam', { team: e.currentTarget.dataset.team }); },
  onAppoint(e) { this.run('appointCaptain', { playerId: e.currentTarget.dataset.id }); },
  onCreateTeamsByCount() { this.run('createTeamsByCount'); },
  onCreateTeam() { this.run('createTeam'); },
  onAddMember(e) {
    const d = e.currentTarget.dataset;
    this.run('addTeamMember', { playerId: d.id, team: d.team });
  },
  onOpenAssign(e) {
    const id = e.currentTarget.dataset.id;
    const target = this.data.pendingView.find(p => p.id === id);
    if (!target) return;
    this.setData({ assignTarget: target, assignSheetOpen: true });
  },
  onCloseAssign() { this.setData({ assignSheetOpen: false, assignTarget: null }); },
  noop() {},
  onPickTeam(e) {
    const team = e.currentTarget.dataset.team;
    const target = this.data.assignTarget;
    if (!target || !team) return;
    const choice = this.data.teamChoices.find(c => c.key === team);
    if (choice && choice.full) { wx.showToast({ title: '这支队伍已满员', icon: 'none' }); return; }
    const action = target.isMe ? 'joinTeam' : 'addTeamMember';
    const data = target.isMe ? { team } : { playerId: target.id, team };
    this.run(action, data).then(() => {
      if (!this.data.error) this.setData({ assignSheetOpen: false, assignTarget: null });
    });
  },
  onRemoveCaptain(e) { this.run('removeCaptain', { team: e.currentTarget.dataset.team }); },
  onMemberTap(e) {
    const d = e.currentTarget.dataset;
    if (d.act === 'leave') this.run('leaveTeam', { team: d.team });
    else if (d.act === 'captainRemove') this.run('captainRemove', { playerId: d.id });
  },
  onCaptainPick(e) { this.run('captainPick', { playerId: e.currentTarget.dataset.id }); },
  onOpenFormat() { this.setData({ formatModal: true }); },
  onCloseFormat() { this.setData({ formatModal: false }); },
  onOpenEdit() {
    const s = this.data.session || {};
    const parts = meta.splitTime(s.time);
    this.setData({
      editModal: true,
      metaDraft: {
        date: parts.date,
        clock: parts.clock || '19:00',
        location: meta.normalizeLocation(s.location),
        assignMode: s.assignMode === 'captain' ? 'captain' : 'self',
        teamSize: Number(s.teamSize) || 4,
        venueMode: s.venueId ? 'venue' : 'manual',
        venueId: s.venueId || '',
        venueName: s.venueId ? meta.normalizeLocation(s.location) : '',
        venues: this.data.metaDraft.venues || [],
        venueNames: this.data.metaDraft.venueNames || [],
        venueIndex: 0
      }
    });
    return this.loadActiveVenues();
  },
  onCloseEdit() { this.setData({ editModal: false }); },
  onEditTimeDate(e) { this.setData({ 'metaDraft.date': e.detail.value }); },
  onEditTimeClock(e) { this.setData({ 'metaDraft.clock': e.detail.value }); },
  onEditLocation(e) { this.setData({ 'metaDraft.location': e.detail.value }); },
  onEditMode(e) { this.setData({ 'metaDraft.assignMode': e.currentTarget.dataset.mode }); },
  onEditSize(e) { this.setData({ 'metaDraft.teamSize': Number(e.currentTarget.dataset.size) }); },
  onClearTime() { this.setData({ 'metaDraft.date': '' }); },
  onClearLocation() { this.setData({ 'metaDraft.location': '' }); },
  onSaveDetails() {
    const s = this.data.session || {};
    const d = this.data.metaDraft;
    const patch = { time: meta.composeTime(d.date, d.clock) };
    if (patch.time === (s.time || '')) delete patch.time;
    if (d.venueMode === 'venue' && d.venueId) {
      if (d.venueId !== (s.venueId || '')) patch.venueId = d.venueId;
    } else {
      if (s.venueId) patch.venueId = '';
      const location = (d.location || '').trim();
      if (location !== (s.location || '')) patch.location = location;
    }
    if (this.data.canEditSetup) {
      if (d.assignMode !== s.assignMode) patch.assignMode = d.assignMode;
      if (Number(d.teamSize) !== (Number(s.teamSize) || 4)) patch.teamSize = Number(d.teamSize);
    }
    if (!Object.keys(patch).length) { this.setData({ editModal: false }); return; }
    realtime.markActivity(this);
    wx.showLoading({ title: '处理中' });
    return api.call('updateSessionDetails', Object.assign({ sessionId: this.data.sessionId }, patch))
      .then(() => { wx.hideLoading(); return this.refresh(); })
      .then(() => {
        if (!this.data.error) this.setData({ editModal: false });
      })
      .catch(e => {
        wx.hideLoading();
        wx.showToast({ title: e.message, icon: 'none' });
        this.refresh();
      });
  },
  onFormat(e) {
    const format = e.currentTarget.dataset.format;
    if (!this.data.canGroupsKnockout && format === 'groups_knockout') return;
    if (format === 'round_robin' || format === 'groups_knockout') this.setData({ format });
  },
  onAdvance(e) { this.setData({ advanceCount: Number(e.currentTarget.dataset.count) }); },
  onGenerate() {
    if (this.data.generating) return;
    if (!this.data.canGroupsKnockout && this.data.format === 'groups_knockout') return;
    this.setData({ generating: true });
    return this.run('generateMatches', { format: this.data.format, advanceCount: this.data.advanceCount })
      .then(() => this.setData({
        generating: false,
        formatModal: this.data.formatModal && !!this.data.error
      }));
  },
  onAppend() { this.run('appendTeamMatches'); },
  onGenerateKnockout() { this.run('generateKnockout'); },
  onShareSummary() {
    wx.showLoading({ title: '生成中' });
    api.call('getSessionSummary', { sessionId: this.data.sessionId }).then(r => {
      return new Promise((resolve, reject) => {
        wx.createSelectorQuery().in(this).select('#poster').fields({ node: true, size: true }).exec(res => {
          const node = res && res[0] && res[0].node;
          if (!node) { wx.hideLoading(); wx.showToast({ title: '画布未就绪', icon: 'none' }); resolve(null); return; }
          poster.renderSessionSummary(node, r.summary).then(path => {
            wx.hideLoading();
            if (wx.showShareImageMenu) {
              wx.showShareImageMenu({ path, fail: () => {
                wx.previewImage({ urls: [path] });
                wx.showToast({ title: '可长按图片保存后发群', icon: 'none', duration: 2500 });
              }});
            } else if (wx.previewImage) wx.previewImage({ urls: [path] });
            resolve(null);
          }).catch(() => { wx.hideLoading(); wx.showToast({ title: '生成图片失败', icon: 'none' }); resolve(null); });
        });
      });
    }).catch(e => { wx.hideLoading(); wx.showToast({ title: e.message, icon: 'none' }); });
  },
  onShareAppMessage() {
    return {
      title: meta.composeShareTitle(this.data.session || {}),
      path: '/pages/session/session?id=' + this.data.sessionId
    };
  },
  onOpenMatch(e) {
    wx.navigateTo({ url: '/pages/match/match?id=' + e.currentTarget.dataset.id + (this.data.isCreator ? '&creator=1' : '') });
  },

  onOpenVenueDetail() {
    const venue = this.data.venueCard;
    if (!venue) return;
    wx.navigateTo({
      url: '/pages/venue-detail/venue-detail?venueId=' + venue._id,
      fail: () => wx.showToast({ title: '暂时无法打开场馆详情', icon: 'none' })
    });
  },

  onNavigateVenue() {
    const venue = this.data.venueCard;
    if (!venue || !venue.canNavigate) return;
    wx.openLocation({
      latitude: venue.latitude,
      longitude: venue.longitude,
      name: venue.name,
      address: venue.address,
      scale: 18
    });
  },

  loadActiveVenues() {
    return api.call('listVenues').then(r => {
      const venues = (r.venues || []).filter(v => v && v.status === 'active' && v._id);
      this.setData({ 'metaDraft.venues': venues, 'metaDraft.venueNames': venues.map(v => v.name || ''),
        'metaDraft.venueIndex': 0 });
    }).catch(() => {
      this.setData({ 'metaDraft.venues': [], 'metaDraft.venueNames': [], 'metaDraft.venueIndex': 0 });
    });
  },

  onEditVenueMode(e) {
    const mode = e.currentTarget.dataset.mode === 'venue' ? 'venue' : 'manual';
    this.setData({ 'metaDraft.venueMode': mode, 'metaDraft.venueId': '', 'metaDraft.venueName': '',
      'metaDraft.location': '', 'metaDraft.venueIndex': 0 });
  },

  onEditVenuePick(e) {
    const idx = Number(e.detail.value) || 0;
    const venues = this.data.metaDraft.venues || [];
    const venue = venues[idx];
    if (venue) this.setData({ 'metaDraft.venueIndex': idx, 'metaDraft.venueId': venue._id,
      'metaDraft.venueName': venue.name || '' });
  }
});
