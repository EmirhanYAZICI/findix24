/* Findix365 — Local-First Open-Source CRM & ERP Platform SPA (Bilingual TR / EN) */
(function () {
  "use strict";

  const state = {
    view: "dashboard",
    subTab: "",
    hubCat: "crm",
    crmMode: "kanban",
    crmStageFilter: "All",
    crmGroupFilter: "All",
    mapStageFilter: "All",
    crmSortKey: "score",
    crmSortDir: -1,
    selectedLeads: new Set(),
    drawerLead: null,
    bootstrap: null,
    scrapePollTimer: null,
    queuePollTimer: null,
    competitorPollTimer: null,
    chatHistory: [],
    loadedChatUrl: "",
    mailPreviewHtml: "",
    authMode: "login",
    lastCompareData: null,
    lastSeoData: null,
    lastGeoData: null,
    lastDomainData: null,
    lastTrafficData: null,
    lastTrendsData: null,
    logoCacheKey: "",
    logoVersion: 1,
    searchTimer: null,
    ftsMatchNames: null,
    teamChannel: "general",
    teamPollTimer: null,
    lastTeamHealth: null,
    invTab: "stock",
    lastTrendyolDryRun: null,
    lastPeopleIntel: null,
    intTier: "all",
    tourIndex: 0,
    tourActive: false,
    tourMode: "global",
    tourView: "dashboard",
    guideOpen: false,
    scMiniMapOpen: true,
    scSelectedNames: new Set(),
    pendingMailLead: null,
    worktimeState: null,
    worktimeAdminData: null,
    worktimeTab: "me",
    worktimeTickTimer: null,
    settingsTab: "company",
    lastLogoStats: null,
    lastPerfStats: null,
    lastOptimizeRes: null,
    erpTab: "overview",
    erpData: null,
    assistantTab: "chat",
    assistantState: null,
    assistantChat: [],
    assistantLastTest: null,
    importRawText: "",
    importPreview: null,
    seoSites: null,
    seoActiveSiteId: 0,
    seoLastSiteAudit: null,
    dbBackups: null,
    dashRange: "all",
    dashDistMode: "stage",
    theme: "light",
    calYear: new Date().getFullYear(),
    calMonth: new Date().getMonth(),
    calSelectedDay: "",
    cfScope: "day",
    cfGroupFilter: "All",
    cfLinkMode: false,
    cfLinkFromId: null,
    cfLinkType: "next",
    workStatus: "on",
  };

  function _wtFmtDur(sec) {
    const s = Math.max(0, Math.floor(Number(sec || 0)));
    const hh = String(Math.floor(s / 3600)).padStart(2, "0");
    const mm = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
    const ss = String(s % 60).padStart(2, "0");
    return `${hh}:${mm}:${ss}`;
  }

  function _wtFmtShort(sec) {
    const s = Math.max(0, Math.floor(Number(sec || 0)));
    const hh = String(Math.floor(s / 3600)).padStart(2, "0");
    const mm = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
    return `${hh}:${mm}`;
  }

  function syncWorktimePill() {
    const btn = $("fxWorkStatusBtn");
    const lbl = $("fxWorkStatusLbl");
    if (!btn || !lbl) return;
    const isTr = currentLang() === "tr";
    const active = state.worktimeState && state.worktimeState.active;
    if (active) {
      const onBreak = active.status === "break";
      btn.classList.toggle("is-break", onBreak);
      btn.classList.toggle("is-working", !onBreak);
      const tVal = onBreak ? _wtFmtShort(active.break_seconds) : _wtFmtShort(active.work_seconds);
      lbl.textContent = onBreak
        ? `${isTr ? "Molada" : "Break"} ${tVal}`
        : `${isTr ? "Çalışıyor" : "Working"} ${tVal}`;
      return;
    }
    btn.classList.remove("is-working");
    const fallbackBreak = state.workStatus === "break";
    btn.classList.toggle("is-break", fallbackBreak);
    lbl.textContent = fallbackBreak ? tr("work_status_break", isTr ? "Molada" : "Away") : tr("work_status_on", isTr ? "Mesai" : "Shift");
  }

  function applyWorkStatus(st) {
    const mode = st === "break" ? "break" : "on";
    state.workStatus = mode;
    try { localStorage.setItem("findix365_work_status", mode); } catch (_e) { /* ignore */ }
    syncWorktimePill();
  }

  async function refreshWorktimeState() {
    try {
      const wt = await apiGet("/api/worktime/me");
      state.worktimeState = wt;
      if (wt && wt.active) {
        state.workStatus = wt.active.status === "break" ? "break" : "on";
      }
      syncWorktimePill();
    } catch (_e) { /* ignore when locked */ }
  }

  function renderWorktimeDialog() {
    const body = $("wtDialogBody");
    if (!body) return;
    const isTr = currentLang() === "tr";
    const wt = state.worktimeState || { active: null, today_work_seconds: 0, today_break_seconds: 0, today_sessions: [] };
    const active = wt.active;
    const tab = state.worktimeTab || "me";
    const auth = (state.bootstrap && state.bootstrap.auth) || {};
    const canAdmin = !auth.auth_required || (auth.signed_in_user && auth.signed_in_user.role === "admin");

    const titleEl = $("wtDialogTitle");
    if (titleEl) titleEl.textContent = isTr ? "Mesai & Mola Takibi" : "Shift & Break Tracking";
    const subEl = $("wtDialogSub");
    if (subEl) subEl.textContent = isTr ? "Çalışma hedefinizi (4 / 6 / 8 saat), mola sürelerinizi ve gün sonu özetinizi canlı takip edin." : "Track shift targets (4h / 6h / 8h), break durations, and end-of-day totals live.";

    let contentHtml = "";
    if (tab === "admin" && canAdmin) {
      const adm = state.worktimeAdminData || { summary: {}, sessions: [], date_key: new Date().toISOString().slice(0, 10) };
      const sum = adm.summary || {};
      const rows = adm.sessions || [];
      contentHtml = `
        <div class="wt-kpi-grid">
          <div class="wt-kpi"><span>${isTr ? "Toplam Oturum" : "Sessions"}</span><strong>${sum.total_sessions || 0}</strong></div>
          <div class="wt-kpi"><span>${isTr ? "Şu An Çalışan" : "Working Now"}</span><strong>${sum.working_now || 0}</strong></div>
          <div class="wt-kpi"><span>${isTr ? "Molada" : "On Break"}</span><strong>${sum.on_break_now || 0}</strong></div>
          <div class="wt-kpi"><span>${isTr ? "Toplam Net Süre" : "Total Net Work"}</span><strong>${_wtFmtShort(sum.total_work_seconds || 0)}</strong></div>
        </div>
        <div style="display:flex;align-items:center;justify-content:space-between;margin:10px 0 8px;gap:8px;flex-wrap:wrap">
          <label style="display:flex;align-items:center;gap:6px;font-size:12.5px">
            ${isTr ? "Tarih:" : "Date:"}
            <input id="wtAdminDate" type="date" value="${esc(adm.date_key || "")}" style="padding:4px 8px;font-size:12.5px" />
          </label>
          <button id="wtAdminRefreshBtn" type="button" class="btn btn-secondary btn-sm">${isTr ? "Yenile" : "Refresh"}</button>
        </div>
        <div class="table-wrap" style="max-height:280px;overflow:auto">
          <table class="op-table">
            <thead><tr>
              <th>${isTr ? "Çalışan" : "Employee"}</th>
              <th>${isTr ? "Durum" : "Status"}</th>
              <th>${isTr ? "Hedef" : "Target"}</th>
              <th>${isTr ? "Başlangıç / Bitiş" : "Start / End"}</th>
              <th>${isTr ? "Net Çalışma" : "Net Work"}</th>
              <th>${isTr ? "Mola (Adet)" : "Breaks"}</th>
              <th>${isTr ? "İlerleme" : "Progress"}</th>
            </tr></thead>
            <tbody>
              ${rows.length ? rows.map((s) => {
                const stCls = s.status === "working" ? "badge-ok" : (s.status === "break" ? "badge-info" : "badge-muted");
                const stLbl = s.status === "working" ? (isTr ? "Çalışıyor" : "Working") : (s.status === "break" ? (isTr ? "Molada" : "Break") : (isTr ? "Bitti" : "Ended"));
                return `<tr>
                  <td><strong>${esc(s.display_name || s.username)}</strong><br/><span class="approval-meta">@${esc(s.username)}</span></td>
                  <td><span class="badge ${stCls}">${stLbl}</span></td>
                  <td>${Math.round((s.shift_target_minutes || 480) / 60)} ${isTr ? "sa" : "h"}</td>
                  <td style="white-space:nowrap">${esc(s.started_hhmm || "-")} / ${esc(s.ended_hhmm || "-")}</td>
                  <td style="font-variant-numeric:tabular-nums"><strong>${_wtFmtDur(s.work_seconds)}</strong></td>
                  <td style="font-variant-numeric:tabular-nums">${_wtFmtShort(s.break_seconds)} (${s.break_count || 0})</td>
                  <td>%${s.completion_pct || 0}</td>
                </tr>`;
              }).join("") : `<tr><td colspan="7" style="text-align:center;color:var(--fx-muted)">${isTr ? "Bu tarih için mesai kaydı bulunamadı." : "No shift records for this date."}</td></tr>`}
            </tbody>
          </table>
        </div>
      `;
    } else {
      const targetMin = active ? active.shift_target_minutes : 480;
      const pct = active ? (active.completion_pct || 0) : 0;
      const stLabel = !active
        ? (isTr ? "Mesai Başlatılmadı" : "Off Shift")
        : (active.status === "break" ? (isTr ? "Molada" : "On Break") : (isTr ? "Çalışıyor" : "Working"));
      const stCls = !active ? "badge-muted" : (active.status === "break" ? "badge-info" : "badge-ok");
      const breaks = (active && active.breaks) || [];
      contentHtml = `
        <div class="wt-status-hero">
          <div>
            <span class="badge ${stCls}">${stLabel}</span>
            <div class="wt-big-timer">${_wtFmtDur(active ? active.work_seconds : wt.today_work_seconds)}</div>
            <div class="approval-meta">${isTr ? "Bugün net çalışma" : "Net work today"} · ${isTr ? "Mola:" : "Break:"} ${_wtFmtDur(active ? active.break_seconds : wt.today_break_seconds)}</div>
          </div>
          <div class="wt-hero-meta">
            <div>${isTr ? "Hedef:" : "Target:"} <strong>${Math.round(targetMin / 60)} ${isTr ? "saat" : "hours"}</strong></div>
            <div>${isTr ? "Kalan:" : "Remaining:"} <strong>${active ? _wtFmtDur(active.remaining_seconds) : _wtFmtShort(targetMin * 60)}</strong></div>
            <div>${isTr ? "Tamamlanma:" : "Progress:"} <strong>%${pct}</strong></div>
          </div>
        </div>
        <div class="wt-progress-track"><div class="wt-progress-fill" style="width:${pct}%"></div></div>
        ${!active ? `
          <div class="wt-start-row">
            <label style="flex:1;min-width:150px">
              ${isTr ? "Mesai Süresi Hedefi" : "Shift Target"}
              <select id="wtTargetSel">
                <option value="240">${isTr ? "4 Saat (Yarım Gün)" : "4 Hours (Half Day)"}</option>
                <option value="360">${isTr ? "6 Saat" : "6 Hours"}</option>
                <option value="480" selected>${isTr ? "8 Saat (Tam Gün)" : "8 Hours (Full Day)"}</option>
                <option value="540">${isTr ? "9 Saat" : "9 Hours"}</option>
              </select>
            </label>
            <button id="wtStartBtn" type="button" class="btn btn-primary">${isTr ? "Mesai Başlat" : "Start Shift"}</button>
          </div>
        ` : `
          <div class="wt-controls-row">
            ${active.status === "working" ? `
              <input id="wtBreakReason" type="text" placeholder="${isTr ? "Mola sebebi (ör. Öğle Arası)" : "Break reason (e.g. Lunch)"}" style="flex:1;min-width:160px" />
              <button id="wtBreakStartBtn" type="button" class="btn btn-secondary">${isTr ? "Mola Ver" : "Take Break"}</button>
            ` : `
              <button id="wtBreakEndBtn" type="button" class="btn btn-primary">${isTr ? "Moladan Dön (Devam)" : "Resume Work"}</button>
            `}
            <button id="wtEndShiftBtn" type="button" class="btn btn-danger">${isTr ? "Mesaiyi Bitir" : "End Shift"}</button>
          </div>
        `}
        <div class="wt-breaks-box">
          <div class="wt-sub-head">${isTr ? "Bugünkü Molalar" : "Today's Breaks"} (${breaks.length})</div>
          ${breaks.length ? `
            <div class="table-wrap" style="max-height:150px;overflow:auto">
              <table class="op-table">
                <thead><tr><th>${isTr ? "Başlangıç" : "Start"}</th><th>${isTr ? "Bitiş" : "End"}</th><th>${isTr ? "Süre" : "Duration"}</th><th>${isTr ? "Sebep" : "Reason"}</th></tr></thead>
                <tbody>
                  ${breaks.map((b) => `<tr>
                    <td>${esc(b.started_hhmm)}</td>
                    <td>${esc(b.ended_hhmm || (isTr ? "Devam ediyor" : "Active"))}</td>
                    <td>${_wtFmtDur(b.duration_seconds)}</td>
                    <td>${esc(b.reason || "-")}</td>
                  </tr>`).join("")}
                </tbody>
              </table>
            </div>
          ` : `<div class="approval-meta">${isTr ? "Henüz mola kaydı yok." : "No breaks logged yet."}</div>`}
        </div>
      `;
    }

    body.innerHTML = `
      <div class="st-tabs" style="margin-bottom:12px">
        <button type="button" class="st-tab ${tab === "me" ? "active" : ""}" data-wt-tab="me">${isTr ? "Benim Mesaim" : "My Shift"}</button>
        ${canAdmin ? `<button type="button" class="st-tab ${tab === "admin" ? "active" : ""}" data-wt-tab="admin">${isTr ? "Yönetici Ekip Özeti" : "Admin Team View"}</button>` : ""}
      </div>
      ${contentHtml}
    `;

    body.querySelectorAll("[data-wt-tab]").forEach((btn) => {
      btn.onclick = async () => {
        state.worktimeTab = btn.dataset.wtTab;
        if (state.worktimeTab === "admin") {
          try { state.worktimeAdminData = await apiGet("/api/worktime/admin"); } catch (e) { showToast(e.message, true); }
        }
        renderWorktimeDialog();
      };
    });
    if ($("wtStartBtn")) {
      $("wtStartBtn").onclick = async () => {
        try {
          const res = await apiPost("/api/worktime/start", { target_minutes: Number($("wtTargetSel").value || 480) });
          state.worktimeState = res.state;
          syncWorktimePill();
          renderWorktimeDialog();
          showToast(isTr ? "Mesai başlatıldı." : "Shift started.", "success");
        } catch (e) { showToast(e.message, true); }
      };
    }
    if ($("wtBreakStartBtn")) {
      $("wtBreakStartBtn").onclick = async () => {
        try {
          const res = await apiPost("/api/worktime/break/start", { reason: ($("wtBreakReason") && $("wtBreakReason").value) || "" });
          state.worktimeState = res.state;
          syncWorktimePill();
          renderWorktimeDialog();
          showToast(isTr ? "Mola başlatıldı." : "Break started.");
        } catch (e) { showToast(e.message, true); }
      };
    }
    if ($("wtBreakEndBtn")) {
      $("wtBreakEndBtn").onclick = async () => {
        try {
          const res = await apiPost("/api/worktime/break/end", {});
          state.worktimeState = res.state;
          syncWorktimePill();
          renderWorktimeDialog();
          showToast(isTr ? "Çalışmaya devam ediliyor." : "Resumed work.", "success");
        } catch (e) { showToast(e.message, true); }
      };
    }
    if ($("wtEndShiftBtn")) {
      $("wtEndShiftBtn").onclick = async () => {
        try {
          const res = await apiPost("/api/worktime/end", {});
          state.worktimeState = res.state;
          syncWorktimePill();
          renderWorktimeDialog();
          showToast(isTr ? "Gün sonu mesai kaydı kapatıldı." : "Shift ended and saved.", "success");
        } catch (e) { showToast(e.message, true); }
      };
    }
    if ($("wtAdminRefreshBtn")) {
      $("wtAdminRefreshBtn").onclick = async () => {
        const d = ($("wtAdminDate") && $("wtAdminDate").value) || "";
        try {
          state.worktimeAdminData = await apiGet(`/api/worktime/admin${d ? `?date=${encodeURIComponent(d)}` : ""}`);
          renderWorktimeDialog();
        } catch (e) { showToast(e.message, true); }
      };
    }
    if ($("wtAdminDate")) {
      $("wtAdminDate").onchange = () => { if ($("wtAdminRefreshBtn")) $("wtAdminRefreshBtn").click(); };
    }
  }

  async function openWorktimeDialog(initialTab) {
    const dlg = $("worktimeDialog");
    if (!dlg) return;
    state.worktimeTab = initialTab || "me";
    await refreshWorktimeState();
    if (state.worktimeTab === "admin") {
      try { state.worktimeAdminData = await apiGet("/api/worktime/admin"); } catch (_e) { /* ignore */ }
    }
    renderWorktimeDialog();
    if (typeof dlg.showModal === "function" && !dlg.open) dlg.showModal();
    clearInterval(state.worktimeTickTimer);
    state.worktimeTickTimer = setInterval(() => {
      if (!dlg.open) {
        clearInterval(state.worktimeTickTimer);
        return;
      }
      if (state.worktimeState && state.worktimeState.active) {
        if (state.worktimeState.active.status === "working") {
          state.worktimeState.active.work_seconds += 1;
          state.worktimeState.active.remaining_seconds = Math.max(0, state.worktimeState.active.remaining_seconds - 1);
          const tSec = Math.max(60, state.worktimeState.active.shift_target_minutes * 60);
          state.worktimeState.active.completion_pct = Math.min(100, Math.round((state.worktimeState.active.work_seconds / tSec) * 100));
        } else if (state.worktimeState.active.status === "break") {
          state.worktimeState.active.break_seconds += 1;
          if (state.worktimeState.active.breaks && state.worktimeState.active.breaks[0] && !state.worktimeState.active.breaks[0].ended_at) {
            state.worktimeState.active.breaks[0].duration_seconds += 1;
          }
        }
        syncWorktimePill();
        if (state.worktimeTab === "me") {
          const big = document.querySelector(".wt-big-timer");
          if (big) big.textContent = _wtFmtDur(state.worktimeState.active.work_seconds);
        }
      }
    }, 1000);
  }

  function applyTheme(themeName) {
    const t = themeName === "dark" ? "dark" : "light";
    state.theme = t;
    document.documentElement.setAttribute("data-theme", t);
    try { localStorage.setItem("findix365_theme", t); } catch (_e) { /* ignore */ }
    const bLight = $("btnThemeLight");
    const bDark = $("btnThemeDark");
    if (bLight) bLight.classList.toggle("active", t === "light");
    if (bDark) bDark.classList.toggle("active", t === "dark");
    if (state.view === "dashboard" && state.bootstrap) {
      const root = $("viewRoot");
      if (root) renderDashboard(root);
    }
    const mf = $("mapFrame");
    if (mf && mf.contentWindow) {
      try {
        mf.contentWindow.postMessage({ type: "findix-theme", theme: t }, window.location.origin);
      } catch (_e) { /* cross-origin safe */ }
    }
    const smf = $("scMiniMapFrame");
    if (smf && smf.contentWindow) {
      try {
        smf.contentWindow.postMessage({ type: "findix-theme", theme: t }, window.location.origin);
      } catch (_e) { /* cross-origin safe */ }
    }
  }

  function renderNotificationsPopover() {
    const pop = $("notifPopover");
    const dot = $("fxNotifDot");
    const bs = state.bootstrap;
    if (!pop || !bs) return;
    const isTr = currentLang() === "tr";
    const openTasks = (bs.tasks || []).filter((t) => t.status !== "Completed");
    const urgentTasks = openTasks.filter((t) => t.priority === "High").slice(0, 4);
    const showTasks = urgentTasks.length ? urgentTasks : openTasks.slice(0, 4);
    const pendingMail = Number((bs.queue_status && bs.queue_status.counts && bs.queue_status.counts.pending) || 0);
    if (dot) dot.hidden = !(openTasks.length > 0 || pendingMail > 0);
    pop.innerHTML = `
      <div class="fx-notif-head">
        <span>${esc(tr("notif_title", "Notifications"))}</span>
        <span class="db-count-chip">${openTasks.length + (pendingMail > 0 ? 1 : 0)}</span>
      </div>
      ${pendingMail > 0 ? `<div class="fx-notif-item" data-nnav="queue"><strong>${pendingMail} ${esc(tr("notif_pending_queue", "Pending Outbox Emails"))}</strong><span class="fx-notif-meta">${isTr ? "Giden Kuyruğuna git" : "Open Outbox Queue"}</span></div>` : ""}
      ${showTasks.map((t) => `<div class="fx-notif-item" data-nnav="tasks"><strong>${esc(t.title)}</strong><span class="fx-notif-meta">${esc(t.company || tr("dash_general", "General"))}${t.due_date ? " · " + esc(t.due_date) : ""}</span></div>`).join("")}
      ${!showTasks.length && pendingMail === 0 ? `<div class="fx-notif-meta" style="padding:12px 6px;text-align:center">${esc(tr("notif_empty", "No urgent tasks or pending items."))}</div>` : ""}
    `;
    pop.querySelectorAll("[data-nnav]").forEach((el) => {
      el.onclick = () => { pop.hidden = true; navigate(el.dataset.nnav); };
    });
  }

  function tr(key, fallback) {
    if (window.FindixI18n && typeof window.FindixI18n.t === "function") {
      return window.FindixI18n.t(key, fallback);
    }
    return fallback != null ? fallback : key;
  }

  function currentLang() {
    return window.FindixI18n ? window.FindixI18n.getLang() : "tr";
  }

  function formatUsd(val) {
    const n = Number(val || 0);
    if (!Number.isFinite(n)) return "$0";
    return "$" + n.toLocaleString(currentLang() === "tr" ? "tr-TR" : "en-US", { maximumFractionDigits: 0 });
  }

  function prioLabel(p) {
    const raw = p || "Normal";
    if (raw === "High") return tr("prio_high", "High");
    if (raw === "Low") return tr("prio_low", "Low");
    return tr("prio_normal", "Normal");
  }

  const NAV_GROUPS = [
    {
      labelKey: "grp_workspace",
      label: "WORKSPACE",
      items: [
        { id: "dashboard", titleKey: "nav_dashboard", title: "Overview", badgeKey: "" },
        { id: "assistant", titleKey: "nav_assistant", title: "AI Assistant", badgeKey: "" },
        { id: "hub", titleKey: "nav_hub", title: "Tool Hub", badgeKey: "" },
        { id: "team", titleKey: "nav_team", title: "Team Chat", badgeKey: "" },
        { id: "inventory", titleKey: "nav_inventory", title: "Inventory & Sync", badgeKey: "" },
        { id: "crm", titleKey: "nav_crm", title: "CRM Pipeline", badgeKey: "leads" },
        { id: "quotes", titleKey: "nav_quotes", title: "Quotes", badgeKey: "" },
        { id: "erp", titleKey: "nav_erp", title: "ERP Suite", badgeKey: "" },
        { id: "tasks", titleKey: "nav_tasks", title: "Tasks", badgeKey: "tasks" },
      ],
    },
    {
      labelKey: "grp_discovery",
      label: "DISCOVERY & MAP",
      items: [
        { id: "scrape", titleKey: "nav_scrape", title: "Lead Discovery", badgeKey: "" },
        { id: "map", titleKey: "nav_map", title: "3D Territory Map", badgeKey: "" },
      ],
    },
    {
      labelKey: "grp_outreach",
      label: "OUTREACH",
      items: [
        { id: "mail", titleKey: "nav_mail", title: "Mail Studio", badgeKey: "" },
        { id: "queue", titleKey: "nav_queue", title: "Outbox & IMAP", badgeKey: "queue" },
      ],
    },
    {
      labelKey: "grp_intelligence",
      label: "INTELLIGENCE",
      items: [
        { id: "seo", titleKey: "nav_seo", title: "SEO & GEO Lab", badgeKey: "" },
        { id: "compare", titleKey: "nav_compare", title: "Company Compare", badgeKey: "" },
        { id: "domain", titleKey: "nav_domain", title: "Domain & Traffic", badgeKey: "" },
        { id: "competitors", titleKey: "nav_competitors", title: "Regional Audit", badgeKey: "" },
        { id: "chat", titleKey: "nav_chat", title: "AI Site Chat", badgeKey: "" },
      ],
    },
    {
      labelKey: "grp_system",
      label: "SYSTEM",
      items: [
        { id: "integrations", titleKey: "nav_integrations", title: "Integrations", badgeKey: "" },
        { id: "settings", titleKey: "nav_settings", title: "Settings", badgeKey: "" },
      ],
    },
  ];

  const WORKSPACE_TABS = [
    { id: "dashboard", labelKey: "sub_summary", label: "Executive Summary", target: "dashboard" },
    { id: "assistant", labelKey: "sub_assistant", label: "AI Copilot", target: "assistant" },
    { id: "team", labelKey: "sub_team", label: "Team Chat", target: "team" },
    { id: "crm", labelKey: "sub_crm", label: "CRM Pipeline", target: "crm" },
    { id: "tasks", labelKey: "sub_tasks", label: "Follow-Up Tasks", target: "tasks" },
  ];
  const OUTREACH_TABS = [
    { id: "mail", labelKey: "sub_composer", label: "Campaign Studio", target: "mail" },
    { id: "queue", labelKey: "sub_drip", label: "Drip Queue & IMAP", target: "queue" },
  ];
  const INTEL_TABS = [
    { id: "seo", labelKey: "sub_seo", label: "SEO & Site Tracker", target: "seo" },
    { id: "compare", labelKey: "sub_compare", label: "Company Compare", target: "compare" },
    { id: "domain", labelKey: "sub_domain", label: "Domain & Traffic", target: "domain" },
    { id: "competitors", labelKey: "sub_competitors", label: "Regional Competitors", target: "competitors" },
    { id: "chat", labelKey: "sub_chat", label: "AI Site Chat", target: "chat" },
  ];
  const VIEW_SUBTABS = {
    dashboard: WORKSPACE_TABS,
    assistant: WORKSPACE_TABS,
    team: WORKSPACE_TABS,
    crm: WORKSPACE_TABS,
    tasks: WORKSPACE_TABS,
    quotes: WORKSPACE_TABS,
    erp: WORKSPACE_TABS,
    inventory: WORKSPACE_TABS,
    mail: OUTREACH_TABS,
    queue: OUTREACH_TABS,
    seo: INTEL_TABS,
    compare: INTEL_TABS,
    domain: INTEL_TABS,
    competitors: INTEL_TABS,
    chat: INTEL_TABS,
  };

  function getHubCategories() {
    const isTr = currentLang() === "tr";
    return [
      {
        id: "crm",
        title: isTr ? "CRM, Teklif & Kurumsal ERP" : "CRM, Quotes & Enterprise ERP",
        desc: isTr
          ? "Müşteri adaylarını, ticari PDF teklifleri, stok/pazaryeri senkronunu, cari/fatura/kasa ERP süreçlerini ve yapay zeka asistanını yönetin."
          : "Manage leads, commercial PDF quotes, multi-channel stock, accounts/invoices/cashbook ERP modules, and the AI operations copilot.",
        color: "#0b9fff",
        tools: [
          { title: isTr ? "AI Operasyon Asistanı" : "Operational AI Assistant", desc: isTr ? "Bugünkü işleri, gecikmiş görevleri ve sıcak fırsatları kendi API anahtarınızla veya yerel veri motoruyla sorgulayın." : "Query today's tasks, overdue follow-ups, and pipeline plans with your own API key or the Local Data Engine.", view: "assistant" },
          { title: isTr ? "Kanban & CRM Satış Hattı" : "Kanban & CRM Pipeline", desc: isTr ? "Fırsatları Yeni aşamasından Kazanıldı aşamasına anlık hızda taşıyın." : "Move deals from New to Won with instant local persistence.", view: "crm" },
          { title: isTr ? "Ticari Teklif & Proforma PDF" : "Commercial Quotes & PDF", desc: isTr ? "Çok para birimli, KDV/iskonto hesaplı Türkçe/İngilizce kurumsal PDF teklifler üretin." : "Generate multi-currency commercial PDF quotes with automatic Won promotion.", view: "quotes" },
          { title: isTr ? "Modüler Kurumsal ERP" : "Modular Enterprise ERP", desc: isTr ? "Cari/tedarikçi, satın alma mal kabul, fatura, kasa, İK izin/bordro ve üretim iş emirleri." : "Accounts, Purchase Orders, Invoices, Cashbook, HR payroll/leave, and Work Orders.", view: "erp" },
          { title: isTr ? "Özelleştirilebilir Stok & Senkron" : "Customizable Stock & Sync", desc: isTr ? "Çok kanallı SKU, Logo ERP XML/REST, Trendyol/Hepsiburada/N11/Shopier ve webhook stok takibi." : "Manage multi-channel SKUs, Logo ERP XML/REST, marketplaces, and website webhooks.", view: "inventory" },
          { title: isTr ? "Ekip Sohbeti & WhatsApp Görev" : "Team Chat & WA Dispatch", desc: isTr ? "Departman kanalları oluşturun ve çalışanlara tek kaynaktan WhatsApp görev mesajı aktarın." : "Coordinate employees in channels and dispatch assignments straight to WhatsApp groups.", view: "team" },
        ],
      },
      {
        id: "discovery",
        title: isTr ? "Müşteri Keşfi & 3D Harita" : "Discovery & 3D Mapping",
        desc: isTr
          ? "Ücretli harita anahtarı olmadan doğrulanmış B2B firmalar keşfedin, CSV/JSON listeleri mükerrer kontrolüyle aktarın ve saha rotası çıkarın."
          : "Discover B2B prospects without paid map keys, validate/deduplicate CSV imports, and build 3D field routes.",
        color: "#15c0ff",
        tools: [
          { title: isTr ? "Overpass Pro & Harita Keşfi" : "Overpass Pro & Maps Discovery", desc: isTr ? "Sektör ve şehre göre yurt içi/yurt dışı firma keşfi ve doğrulamalı CSV/JSON içe aktarım." : "Discover prospects worldwide by sector and city with validated CSV/JSON import preview.", view: "scrape" },
          { title: isTr ? "OpenFreeMap 3D Bölge Haritası" : "OpenFreeMap 3D Territory", desc: isTr ? "Müşteri kümelerini 3D vektör haritada inceleyin ve en kısa ziyaret rotasını hesaplayın." : "Inspect lead clusters on 3D vector terrain and compute shortest multi-stop routes.", view: "map" },
          { title: isTr ? "Bölgesel Rakip Analizi & PDF" : "Regional Competitor Audit", desc: isTr ? "Hedef şehirdeki rakipleri denetleyin ve PDF analiz raporu indirin." : "Audit nearby competitors in any target city and export a PDF brief.", view: "competitors" },
        ],
      },
      {
        id: "outreach",
        title: isTr ? "E-posta & Gönderim Güvenliği" : "Email & Deliverability",
        desc: isTr
          ? "Spintax B2B e-postalar hazırlayın, DNS SPF/DMARC sağlığını ölçün ve IMAP yanıt/bounce takibi yapın."
          : "Compose spintax B2B proposals, verify DNS SPF/DMARC health, and monitor IMAP replies and bounces.",
        color: "#1777f1",
        tools: [
          { title: isTr ? "Mail Stüdyosu" : "Mail Studio", desc: isTr ? "Logolu HTML ve sade metin şablonlarını canlı önizleme ve spam testiyle hazırlayın." : "Preview Clean Logo and Plain Text layouts live with built-in spam risk scoring.", view: "mail" },
          { title: isTr ? "Aralıklı Gönderim Kuyruğu & IMAP" : "Drip Outbox Queue & IMAP", desc: isTr ? "Günlük kota, 7 gün koruma, .EML dışa aktarım ve otomatik bounce engelleme." : "Human-paced SMTP drip queue with daily quotas, 7-day cooldown, .EML export, and IMAP sync.", view: "queue" },
        ],
      },
      {
        id: "intelligence",
        title: isTr ? "SEO Takibi, GEO & Açık İstihbarat" : "SEO Tracker, GEO & Open Intel",
        desc: isTr
          ? "Kendi web sitelerinizi bağlayıp açık kaynak araçlarla SEO/SSL/DNS skor değişimini izleyin ve rakip siteleri kıyaslayın."
          : "Connect your own websites for continuous open-source SEO/TLS/DNS tracking and benchmark competitors.",
        color: "#7fc7ec",
        tools: [
          { title: isTr ? "SEO, GEO & Kendi Sitemi Takip" : "SEO, GEO & Own-Site Tracker", desc: isTr ? "Kendi sitelerinizi bağlayın; Schema.org, Sitemap, TLS süresi, DNS ve geçmiş skor farkını (Δ) izleyin." : "Track your own sites with Schema.org, Sitemap, TLS expiry, Cloudflare DoH, and score deltas.", view: "seo" },
          { title: isTr ? "Yan Yana Firma Kıyası" : "Side-by-Side Compare", desc: isTr ? "İki web sitesini hız, GEO, otorite ve e-posta altyapısı açısından karşılaştırın." : "Benchmark two websites head-to-head across speed, GEO, authority, and DNS.", view: "compare" },
          { title: isTr ? "Alan Adı & Kişi İstihbaratı" : "Domain & People Intelligence", desc: isTr ? "RDAP yaşı, CommonCrawl, crt.sh alt alan adları, Tranco 1M ve açık iletişim kişileri." : "Inspect RDAP age, CommonCrawl, crt.sh subdomains, Tranco 1M, and public contacts.", view: "domain" },
          { title: isTr ? "AI Web Sitesi Araştırması" : "AI Website Research Chat", desc: isTr ? "Herhangi bir açık web sayfasını yükleyip satış konumlandırma soruları sorun." : "Load any public landing page and ask positioning or sales questions.", view: "chat" },
        ],
      },
    ];
  }

  function $(id) {
    return document.getElementById(id);
  }

  function esc(val) {
    return String(val == null ? "" : val)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function safeExternalUrl(rawUrl) {
    const s = String(rawUrl == null ? "" : rawUrl).trim();
    return /^https?:\/\//i.test(s) ? s : "";
  }

  function replaceCompanyTokens(text, companyName) {
    const cname = String(companyName || "Our Team");
    return String(text == null ? "" : text)
      .replace(/\{\{COMPANY_NAME\}\}/g, cname)
      .replace(/\{COMPANY_NAME\}/g, cname);
  }

  function formatTemplateBody(tpl, companyName) {
    if (!tpl) return "";
    const introTxt = replaceCompanyTokens(tpl.intro || "", companyName);
    const bulletsTxt = (tpl.bullets || []).map((b) => "- " + replaceCompanyTokens(b, companyName)).join("\n");
    const closingTxt = replaceCompanyTokens(tpl.closing || "", companyName);
    return [introTxt, bulletsTxt, closingTxt].filter(Boolean).join("\n\n").trim();
  }

  function navSvg(id) {
    const map = {
      dashboard: '<rect x="3" y="3" width="8" height="9" rx="2.2"></rect><rect x="13" y="3" width="8" height="5.5" rx="2"></rect><rect x="13" y="10.8" width="8" height="10.2" rx="2.2"></rect><rect x="3" y="14.3" width="8" height="6.7" rx="2"></rect><circle cx="7" cy="7.5" r="1.15" fill="currentColor" stroke="none"></circle>',
      assistant: '<path d="M12 3.2 13.7 8.3 18.8 10 13.7 11.7 12 16.8 10.3 11.7 5.2 10l5.1-1.7Z"></path><path d="M18.5 16.5v3.5M16.75 18.25h3.5"></path><circle cx="6" cy="17.5" r="1.35" fill="currentColor" stroke="none"></circle>',
      hub: '<rect x="3.5" y="3.5" width="7" height="7" rx="2.2"></rect><rect x="13.5" y="3.5" width="7" height="7" rx="2.2"></rect><rect x="3.5" y="13.5" width="7" height="7" rx="2.2"></rect><path d="M17 13.5a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7Z"></path><circle cx="17" cy="17" r="1.1" fill="currentColor" stroke="none"></circle>',
      crm: '<path d="M4 19V7.5A1.5 1.5 0 0 1 5.5 6h2A1.5 1.5 0 0 1 9 7.5V19"></path><path d="M10.5 19V5.5A1.5 1.5 0 0 1 12 4h2a1.5 1.5 0 0 1 1.5 1.5V19"></path><path d="M17 19v-8a1.5 1.5 0 0 1 1.5-1.5h1A1.5 1.5 0 0 1 21 11v8"></path><path d="M2.5 19h19"></path>',
      quotes: '<path d="M14 3H7.5A2.5 2.5 0 0 0 5 5.5v13A2.5 2.5 0 0 0 7.5 21h9a2.5 2.5 0 0 0 2.5-2.5V8Z"></path><path d="M14 3v5h5"></path><path d="M8.5 12.5h7M8.5 16h4.2"></path><circle cx="9.2" cy="8.7" r="1.05" fill="currentColor" stroke="none"></circle>',
      erp: '<path d="M12 2.8 20.2 7.4v9.2L12 21.2l-8.2-4.6V7.4Z"></path><path d="M12 12 20.2 7.4M12 12 3.8 7.4M12 12v9.2"></path><circle cx="12" cy="12" r="1.35" fill="currentColor" stroke="none"></circle>',
      tasks: '<rect x="3.8" y="3.8" width="16.4" height="16.4" rx="4"></rect><path d="m8.2 12.2 2.5 2.6 5.2-5.4"></path>',
      scrape: '<circle cx="10.8" cy="10.8" r="6.8"></circle><path d="m19.8 19.8-4.1-4.1"></path><path d="M10.8 7.8v6M7.8 10.8h6"></path>',
      map: '<path d="M3 6.8 9 4.2l6 2.6L21 4.2v13L15 19.8l-6-2.6-6 2.6Z"></path><path d="M9 4.2v13M15 6.8v13"></path><circle cx="12" cy="11.8" r="1.3" fill="currentColor" stroke="none"></circle>',
      mail: '<rect x="2.8" y="5" width="18.4" height="14" rx="2.8"></rect><path d="m3.8 7.2 8.2 5.6 8.2-5.6"></path>',
      queue: '<path d="M3.5 12h3.8l2-5.2 4.2 10.4 2.4-5.2h4.6"></path><circle cx="20.2" cy="12" r="1.15" fill="currentColor" stroke="none"></circle>',
      seo: '<path d="M3.5 19.2h17"></path><path d="M6.5 15.2v-4M12 15.2V6.8M17.5 15.2v-6.2"></path><circle cx="12" cy="4.4" r="1.15" fill="currentColor" stroke="none"></circle>',
      compare: '<rect x="3.2" y="4.2" width="7.2" height="15.6" rx="2.1"></rect><rect x="13.6" y="4.2" width="7.2" height="15.6" rx="2.1"></rect><path d="M6.8 8.8v6.4M17.2 10.4v3.2"></path>',
      domain: '<circle cx="12" cy="12" r="8.6"></circle><path d="M3.6 12h16.8"></path><path d="M12 3.4a12.8 12.8 0 0 1 0 17.2M12 3.4a12.8 12.8 0 0 0 0 17.2"></path>',
      competitors: '<path d="M12 20.8s-6.6-5.7-6.6-11a6.6 6.6 0 0 1 13.2 0c0 5.3-6.6 11-6.6 11Z"></path><circle cx="12" cy="9.8" r="2.3"></circle>',
      chat: '<path d="M5.2 19.2v-2.4A2.6 2.6 0 0 1 3 14.2V7a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v7.2a3 3 0 0 1-3 3H9.2Z"></path><path d="M8.5 9.5h7M8.5 13h4.2"></path>',
      team: '<circle cx="9.2" cy="8.4" r="3"></circle><path d="M3.4 18.6a5.8 5.8 0 0 1 11.6 0"></path><circle cx="16.8" cy="9.6" r="2.2"></circle><path d="M16.2 14.4a4.4 4.4 0 0 1 4.4 4.2"></path>',
      inventory: '<path d="M3.8 8.4 12 4l8.2 4.4v7.2L12 20l-8.2-4.4Z"></path><path d="m3.8 8.4 8.2 4.4 8.2-4.4M12 12.8V20"></path><path d="m8 6.1 8.1 4.4"></path>',
      integrations: '<path d="M9 3.2v3.6M15 3.2v3.6"></path><path d="M6.2 6.8h11.6v4.2a5.8 5.8 0 0 1-11.6 0Z"></path><path d="M12 16.8v4"></path>',
      settings: '<circle cx="12" cy="12" r="3.1"></circle><path d="M19.4 15a1.65 1.65 0 0 0 .32 1.76l.06.06a2 2 0 1 1-2.82 2.82l-.06-.06a1.65 1.65 0 0 0-1.76-.32 1.65 1.65 0 0 0-1 1.46V21a2 2 0 1 1-4 0v-.08a1.65 1.65 0 0 0-1-1.46 1.65 1.65 0 0 0-1.76.32l-.06.06a2 2 0 1 1-2.82-2.82l.06-.06a1.65 1.65 0 0 0 .32-1.76 1.65 1.65 0 0 0-1.46-1H3a2 2 0 1 1 0-4h.08a1.65 1.65 0 0 0 1.46-1 1.65 1.65 0 0 0-.32-1.76l-.06-.06a2 2 0 1 1 2.82-2.82l.06.06a1.65 1.65 0 0 0 1.76.32h.02A1.65 1.65 0 0 0 9.8 3.1V3a2 2 0 1 1 4 0v.08a1.65 1.65 0 0 0 1 1.46h.02a1.65 1.65 0 0 0 1.76-.32l.06-.06a2 2 0 1 1 2.82 2.82l-.06.06a1.65 1.65 0 0 0-.32 1.76v.02a1.65 1.65 0 0 0 1.46 1H21a2 2 0 1 1 0 4h-.08a1.65 1.65 0 0 0-1.46 1Z"></path>',
    };
    return `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${map[id] || map.dashboard}</svg>`;
  }

  function hubSvg(catId, size) {
    const s = size || 20;
    const icons = {
      crm: '<rect x="3" y="4.5" width="4.6" height="15" rx="1.6"></rect><rect x="9.7" y="4.5" width="4.6" height="10.2" rx="1.6"></rect><rect x="16.4" y="4.5" width="4.6" height="13.2" rx="1.6"></rect><circle cx="12" cy="19" r="1.25" fill="currentColor" stroke="none"></circle>',
      discovery: '<path d="M3 6.8 9 4.2l6 2.6L21 4.2v13L15 19.8l-6-2.6-6 2.6Z"></path><path d="M9 4.2v13M15 6.8v13"></path><circle cx="12" cy="11.8" r="1.6" fill="currentColor" stroke="none"></circle>',
      outreach: '<rect x="2.8" y="5" width="18.4" height="14" rx="2.8"></rect><path d="m3.8 7.4 8.2 5.4 8.2-5.4"></path><path d="M16.6 15.2h2.2"></path>',
      intelligence: '<path d="M3.5 19.2h17"></path><path d="M6.4 15.4v-4.2M12 15.4V7M17.6 15.4v-6.4"></path><path d="m6.4 8.6 5.6-4.2 5.6 2.8"></path><circle cx="17.6" cy="7.2" r="1.2" fill="currentColor" stroke="none"></circle>',
    };
    return `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[catId] || icons.crm}</svg>`;
  }

  function showToast(msg, variant) {
    const stack = $("toastStack");
    if (!stack) return;
    let level = "info";
    if (variant === true || variant === "error") level = "error";
    else if (variant === "success") level = "success";

    const iconMap = {
      success: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6"><polyline points="20 6 9 17 4 12"></polyline></svg>',
      error: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>',
      info: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="16" x2="12" y2="12"></line><line x1="12" y1="8" x2="12.01" y2="8"></line></svg>',
    };

    const toast = document.createElement("div");
    toast.className = `bx-toast toast-${level}`;
    toast.setAttribute("role", level === "error" ? "alert" : "status");
    toast.innerHTML = `
      <span class="toast-badge" aria-hidden="true">${iconMap[level]}</span>
      <span class="toast-msg">${esc(msg)}</span>
      <button type="button" class="toast-close" aria-label="Dismiss notification">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
      </button>
    `;
    toast.querySelector(".toast-close").onclick = () => toast.remove();
    stack.appendChild(toast);
    while (stack.children.length > 4) {
      stack.firstElementChild.remove();
    }
    setTimeout(() => {
      if (toast.parentNode) toast.remove();
    }, 4200);
  }

  async function apiGet(url) {
    const res = await fetch(url, { cache: "no-store" });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || data.message || `HTTP ${res.status}`);
    return data;
  }

  async function apiPost(url, body) {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body || {}),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || data.message || `HTTP ${res.status}`);
    return data;
  }

  function activeProfile() {
    const bs = state.bootstrap || {};
    return (bs.profiles || {})[bs.active_company] || {};
  }

  function defaultSiteDomain() {
    const raw = (activeProfile().website || "").trim();
    if (!raw) return "https://example.com";
    return raw.startsWith("http") ? raw : `https://${raw}`;
  }

  const STAGE_TR = {
    "New": "Yeni",
    "Interested": "İlgili",
    "In Discussion": "Görüşmede",
    "Proposal Sent": "Teklif Gönderildi",
    "Follow-Up": "Takip",
    "Won": "Kazanıldı",
    "Lost": "Kaybedildi",
  };
  function stageLabel(stage) {
    const s = stage || "New";
    return currentLang() === "tr" ? (STAGE_TR[s] || s) : s;
  }

  function scoreBadge(score) {
    const n = Number(score || 0);
    const isTr = currentLang() === "tr";
    if (n >= 70) return `<span class="badge badge-hot">${isTr ? "Sıcak" : "Hot"} (${n})</span>`;
    if (n >= 40) return `<span class="badge badge-info">${isTr ? "Ilık" : "Warm"} (${n})</span>`;
    return `<span class="badge badge-muted">${isTr ? "Soğuk" : "Cold"} (${n})</span>`;
  }

  function stageBadge(stage) {
    const colors = (state.bootstrap && state.bootstrap.stage_colors) || {};
    const color = colors[stage] || "#6b7d96";
    return `<span class="badge" style="color:${color}">${esc(stageLabel(stage))}</span>`;
  }

  function filteredLeads() {
    const q = ($("globalSearch").value || "").trim().toLowerCase();
    const leads = (state.bootstrap && state.bootstrap.leads) || [];
    if (!q) return leads;
    const ftsSet = state.ftsMatchNames;
    return leads.filter((l) => {
      if (ftsSet && ftsSet.has(l.business_name)) return true;
      return (
        (l.business_name || "").toLowerCase().includes(q) ||
        (l.email || "").toLowerCase().includes(q) ||
        (l.phone || "").toLowerCase().includes(q) ||
        (l.website || "").toLowerCase().includes(q) ||
        (l.address || "").toLowerCase().includes(q) ||
        (l.notes || "").toLowerCase().includes(q) ||
        (l.tags || "").toLowerCase().includes(q) ||
        (l.stage || "").toLowerCase().includes(q)
      );
    });
  }

  function applyDomI18n(scope) {
    const rootEl = scope || document;
    rootEl.querySelectorAll("[data-i18n]").forEach((el) => {
      const key = el.getAttribute("data-i18n");
      if (key) el.textContent = tr(key, el.textContent);
    });
    rootEl.querySelectorAll("[data-i18n-placeholder]").forEach((el) => {
      const key = el.getAttribute("data-i18n-placeholder");
      if (key) el.setAttribute("placeholder", tr(key, el.getAttribute("placeholder") || ""));
    });
    rootEl.querySelectorAll("[data-i18n-title]").forEach((el) => {
      const key = el.getAttribute("data-i18n-title");
      if (key) {
        const txt = tr(key, "");
        if (txt) {
          el.setAttribute("data-tip", txt);
          el.setAttribute("title", txt);
        }
      }
    });
  }

  function updateModuleGuideBar() {
    const bar = $("fxModuleGuideBar");
    const btn = $("btnToggleModuleGuide");
    if (!bar) return;
    if (btn) btn.classList.toggle("active", Boolean(state.guideOpen));
    if (!state.guideOpen) {
      bar.hidden = true;
      return;
    }
    const g = window.FindixI18n && typeof window.FindixI18n.getModuleGuide === "function"
      ? window.FindixI18n.getModuleGuide(state.view)
      : null;
    if (!g) {
      bar.hidden = true;
      return;
    }
    const isTr = currentLang() === "tr";
    const mTour = window.FindixI18n && typeof window.FindixI18n.getModuleTour === "function"
      ? window.FindixI18n.getModuleTour(state.view)
      : [];
    bar.hidden = false;
    bar.innerHTML = `
      <div class="fx-guide-head">
        <strong>${esc(g.title)}</strong>
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
          ${mTour.length ? `<button type="button" id="btnStartPageBubbles" class="btn btn-primary btn-sm">${esc(tr("guide_start_bubbles", isTr ? "Örnekli Baloncuk Turu" : "Interactive Bubble Tour"))}</button>` : ""}
          <button type="button" id="btnCloseGuideBar" class="btn btn-secondary btn-sm">${esc(tr("btn_close", isTr ? "Kapat" : "Close"))}</button>
        </div>
      </div>
      <div class="fx-guide-steps">
        ${(g.steps || []).map((st, i) => `<button type="button" class="fx-guide-step fx-guide-step-btn" data-jump-tour="${Math.min(i, Math.max(0, mTour.length - 1))}"><span class="fx-guide-num">${i + 1}</span><span>${esc(st)}</span></button>`).join("")}
      </div>
    `;
    const bubbleBtn = $("btnStartPageBubbles");
    if (bubbleBtn) {
      bubbleBtn.onclick = () => startTour(0, state.view);
    }
    bar.querySelectorAll("[data-jump-tour]").forEach((el) => {
      el.onclick = () => startTour(Number(el.dataset.jumpTour || 0), state.view);
    });
    const closeBtn = $("btnCloseGuideBar");
    if (closeBtn) {
      closeBtn.onclick = () => {
        state.guideOpen = false;
        updateModuleGuideBar();
      };
    }
  }

  function applyStaticI18n() {
    const lang = currentLang();
    if (document.documentElement) {
      document.documentElement.lang = lang;
      document.title = lang === "tr"
        ? "Findix365 — Küçük İşletmeler İçin Ücretsiz CRM & ERP"
        : "Findix365 — Open-Source CRM & ERP Platform";
    }
    const isTr = lang === "tr";
    const btnTr = $("btnLangTr");
    const btnEn = $("btnLangEn");
    if (btnTr) btnTr.classList.toggle("active", isTr);
    if (btnEn) btnEn.classList.toggle("active", !isTr);
    applyDomI18n(document);
    if ($("btnFullscreen")) {
      const isFull = Boolean(document.fullscreenElement) || $("appShell").classList.contains("fx-focus-fullscreen");
      const fsTip = isFull ? tr("btn_exit_fullscreen", "Exit Fullscreen") : tr("btn_fullscreen", "Fullscreen");
      $("btnFullscreen").title = fsTip;
      $("btnFullscreen").setAttribute("data-tip", fsTip);
    }
    if ($("tourBackBtn")) $("tourBackBtn").textContent = tr("tour_back", "Back");
    if ($("tourSkipBtn")) $("tourSkipBtn").textContent = tr("tour_skip", "Skip Tour");
    const closeLbl = tr("btn_close", isTr ? "Kapat" : "Close");
    document.querySelectorAll(".fx-modal-close").forEach((b) => {
      b.setAttribute("aria-label", closeLbl);
      b.setAttribute("title", closeLbl);
    });
    updateModuleGuideBar();
  }

  function applyPerfPrefs() {
    const prefs = (state.bootstrap && state.bootstrap.ui_prefs && state.bootstrap.ui_prefs.perf_prefs) || {};
    document.body.classList.toggle("fx-compact", Boolean(prefs.compact_tables));
    document.body.classList.toggle("fx-no-anim", Boolean(prefs.disable_animations || prefs.low_memory_mode));
    if (prefs.low_memory_mode && state.chatHistory.length > 20) {
      state.chatHistory = state.chatHistory.slice(-20);
    }
  }

  function updateChrome() {
    applyStaticI18n();
    applyPerfPrefs();
    const bs = state.bootstrap;
    if (!bs) return;
    const auth = bs.auth || {};
    const opBtn = $("btnOperator");
    const uLbl = $("fxUserLabel");
    const uAv = $("fxUserAvatar");
    if (opBtn) {
      let labelText = "";
      if (auth.signed_in_user) {
        labelText = auth.signed_in_user.display_name || auth.signed_in_user.username;
      } else {
        labelText = auth.auth_required ? tr("btn_sign_in", "Sign In") : (bs.active_company || tr("btn_operators", "Operators"));
      }
      if (uLbl) uLbl.textContent = labelText;
      if (uAv) uAv.textContent = dbInitials(labelText);
    }
    renderNotificationsPopover();
    if (auth.auth_required && !auth.authenticated) {
      $("sbCompany").textContent = tr("lock_sb_company", "Locked Workspace");
      $("sbLeads").textContent = tr("lock_sb_leads", "Sign in required");
      $("sbQueue").textContent = tr("lock_sb_queue", "Local Auth");
      $("sbImap").textContent = tr("lock_sb_imap", "Protected");
      return;
    }

    const comp = bs.active_company || "Acme Group";
    const prof = activeProfile();
    const logoEl = $("topbarLogo");
    const pillEl = document.querySelector(".bx-company-pill");
    const hasCustom = Boolean(prof && prof.has_custom_logo);
    if (logoEl) {
      if (hasCustom) {
        const logoKey = `${comp}:${state.logoVersion}`;
        if (state.logoCacheKey !== logoKey) {
          state.logoCacheKey = logoKey;
          logoEl.src = `/api/company-logo?company=${encodeURIComponent(comp)}&v=${state.logoVersion}`;
        }
        logoEl.hidden = false;
      } else {
        state.logoCacheKey = "";
        logoEl.hidden = true;
      }
    }
    if (pillEl) pillEl.classList.toggle("has-logo", hasCustom);
    applyWorkStatus(state.workStatus);
    $("sbCompany").textContent = prof.display_name || comp;
    if ($("sbBrandDot")) $("sbBrandDot").style.background = prof.color || "#1c788a";

    const sel = $("companySwitch");
    sel.innerHTML = Object.keys(bs.profiles || {})
      .map((name) => `<option value="${esc(name)}" ${name === comp ? "selected" : ""}>${esc(name)}</option>`)
      .join("");

    const stageSel = $("nlStage");
    if (stageSel) {
      const prevStage = stageSel.value;
      stageSel.innerHTML = (bs.stages || [])
        .map((s) => `<option value="${esc(s)}" ${prevStage === s ? "selected" : ""}>${esc(stageLabel(s))}</option>`)
        .join("");
    }

    const qs = bs.queue_status || {};
    const qCounts = qs.counts || {};
    $("sbLeads").textContent = `${(bs.leads || []).length} ${tr("sb_leads_suffix", "leads")}`;
    $("sbQueue").textContent = `${tr("sb_queue_prefix", "Queue")}: ${qCounts.pending || 0} ${tr("sb_pending", "pending")}`;
    const im = bs.imap_status || {};
    $("sbImap").textContent = im.auto_polling ? tr("sb_imap_auto", "IMAP: Auto") : `IMAP: ${im.bounces_marked || 0} ${tr("sb_imap_bounces", "bounces")}`;

    renderSidebar();
    renderSubnav();
  }

  function renderSidebar() {
    const bs = state.bootstrap || {};
    const counts = {
      leads: (bs.leads || []).length,
      tasks: bs.open_task_count || 0,
      queue: (bs.queue_status && bs.queue_status.counts && bs.queue_status.counts.pending) || 0,
    };
    const dashSubLinks = [
      { id: "dashboard", label: tr("sub_summary", "Executive Summary") },
      { id: "assistant", label: tr("nav_assistant", "AI Assistant") },
      { id: "team", label: tr("nav_team", "Team Chat") },
      { id: "crm", label: tr("nav_crm", "CRM Pipeline") },
      { id: "erp", label: tr("nav_erp", "ERP Suite") },
      { id: "calendar", label: tr("nav_sub_calendar", "Calendar") },
    ];
    const isTr = currentLang() === "tr";
    const secondaryActive = NAV_GROUPS.slice(3).some((g) => g.items.some((i) => i.id === state.view));
    const showAll = Boolean(state.navShowAll || secondaryActive);
    const isCollapsed = $("appShell") ? $("appShell").classList.contains("nav-collapsed") : false;
    const html = NAV_GROUPS.map((g, gIdx) => {
      const isSecondary = gIdx >= 3;
      const hiddenCls = isSecondary && !showAll ? " is-extra-hidden" : "";
      const itemsHtml = g.items
        .map((it) => {
          const isDashActive = it.id === "dashboard" && (state.view === "dashboard");
          const active = state.view === it.id ? "active" : "";
          const badgeVal = it.badgeKey ? counts[it.badgeKey] || 0 : 0;
          const badgeHtml = it.badgeKey && badgeVal > 0 ? `<span class="bx-nav-badge">${badgeVal}</span>` : "";
          const dashToggleHtml = it.id === "dashboard"
            ? `<span class="bx-nav-toggle-chev${isCollapsed ? " is-collapsed" : ""}" aria-hidden="true"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"></polyline></svg></span>`
            : "";
          const chevHtml = !dashToggleHtml && active && !badgeHtml ? `<span class="bx-nav-chev">&rsaquo;</span>` : "";
          const labelTxt = it.titleKey ? tr(it.titleKey, it.title) : it.title;
          const ariaExp = it.id === "dashboard" ? ` aria-expanded="${isCollapsed ? "false" : "true"}"` : "";
          const treeHtml = isDashActive
            ? `<div class="bx-sub-tree">${dashSubLinks.map((sl) => `<button type="button" class="bx-sub-link ${sl.id === "dashboard" ? "active" : ""}" data-subnav="${sl.id}"><span class="bx-sub-dot"></span><span>${esc(sl.label)}</span></button>`).join("")}</div>`
            : "";
          return `<button type="button" class="bx-nav-item ${active}${hiddenCls}" data-nav="${it.id}" data-tip="${esc(labelTxt)}" aria-label="${esc(labelTxt)}"${ariaExp}>
            <span class="nav-ic">${navSvg(it.id)}</span>
            <span class="nav-lbl">${esc(labelTxt)}</span>
            ${badgeHtml}${dashToggleHtml}${chevHtml}
          </button>${treeHtml}`;
        })
        .join("");
      const gLabel = g.labelKey ? tr(g.labelKey, g.label) : g.label;
      return `<div class="bx-nav-group-label${hiddenCls}">${esc(gLabel)}</div>${itemsHtml}`;
    }).join("") + `<button type="button" id="btnNavShowMore" class="bx-nav-more-btn" aria-expanded="${showAll ? "true" : "false"}">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="transform:rotate(${showAll ? "180deg" : "0deg"});transition:transform 160ms ease"><polyline points="6 9 12 15 18 9"></polyline></svg>
      <span class="nav-lbl">${showAll ? (isTr ? "Daha az göster" : "Show less") : (isTr ? "Tümünü göster" : "Show more")}</span>
    </button>`;

    const nav = $("sidebarNav");
    nav.innerHTML = html;
    nav.querySelectorAll("[data-nav]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = btn.dataset.nav;
        const sh = $("appShell");
        if (target === "dashboard" && sh) {
          const currentlyCollapsed = sh.classList.contains("nav-collapsed");
          if (currentlyCollapsed) {
            sh.classList.remove("nav-collapsed");
            try { localStorage.setItem("findix365_nav_collapsed", "0"); } catch (_e) { /* ignore */ }
            navigate("dashboard");
          } else if (state.view === "dashboard") {
            sh.classList.add("nav-collapsed");
            try { localStorage.setItem("findix365_nav_collapsed", "1"); } catch (_e) { /* ignore */ }
            renderSidebar();
          } else {
            navigate("dashboard");
          }
          return;
        }
        navigate(target);
      });
    });
    const mapShortcutBtn = $("btnNavOpenMap");
    if (mapShortcutBtn) mapShortcutBtn.classList.toggle("active", state.view === "map");
    const moreBtn = $("btnNavShowMore");
    if (moreBtn) {
      moreBtn.onclick = () => {
        state.navShowAll = !state.navShowAll;
        renderSidebar();
      };
    }
    nav.querySelectorAll("[data-subnav]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const sid = btn.dataset.subnav;
        if (sid === "calendar") {
          if (state.view !== "dashboard") navigate("dashboard");
          setTimeout(() => { const el = $("dbCalendarCard"); if (el) el.scrollIntoView({ behavior: "smooth", block: "start" }); }, 60);
        } else {
          navigate(sid);
        }
      });
    });
  }

  function renderSubnav() {
    const item = NAV_GROUPS.flatMap((g) => g.items).find((i) => i.id === state.view);
    const activeTitle = item ? (item.titleKey ? tr(item.titleKey, item.title) : item.title) : tr("nav_dashboard", "Workspace");
    $("topPageTitle").textContent = activeTitle;

    const tabs = VIEW_SUBTABS[state.view] || [];
    const subNav = $("fxSubNav");
    const tabsBox = $("fxSubNavTabs");
    subNav.style.display = "flex";
    if (!tabs.length) {
      if (tabsBox) tabsBox.innerHTML = `<span class="fx-subnav-title">${esc(activeTitle)}</span>`;
      return;
    }
    tabsBox.innerHTML = tabs
      .map((t, idx) => {
        const isActive =
          (t.target && t.target === state.view) ||
          (!t.target && !t.action && idx === 0);
        const tabLabel = t.labelKey ? tr(t.labelKey, t.label) : t.label;
        return `<button type="button" class="fx-subtab ${isActive ? "active" : ""}" data-tab-idx="${idx}">${esc(tabLabel)}</button>`;
      })
      .join("");
    tabsBox.querySelectorAll(".fx-subtab").forEach((btn) => {
      btn.addEventListener("click", () => {
        const t = tabs[Number(btn.dataset.tabIdx)];
        if (t.action) t.action();
        else if (t.target) navigate(t.target);
      });
    });
  }

  function setCrmMode(mode) {
    state.crmMode = mode;
    renderSubnav();
    renderView();
  }

  function setInvTab(tab) {
    state.invTab = tab;
    renderSubnav();
    renderView();
  }

  function navigate(viewId) {
    state.view = viewId;
    if (viewId !== "team" && state.teamPollTimer) {
      clearInterval(state.teamPollTimer);
      state.teamPollTimer = null;
    }
    renderSidebar();
    renderSubnav();
    renderView();
  }

  function renderView() {
    const root = $("viewRoot");
    if (!state.bootstrap) {
      root.innerHTML = `<div class="card"><p>${currentLang() === "tr" ? "Findix365 çalışma alanı yükleniyor..." : "Loading Findix365 workspace..."}</p></div>`;
      return;
    }
    const auth = state.bootstrap.auth || {};
    if (auth.auth_required && !auth.authenticated) {
      root.innerHTML = `
        <div class="card" style="max-width:480px;margin:48px auto;text-align:center">
          <div class="fx-dialog-wordmark fx-lock-wordmark" aria-label="Findix365">Findix<span>365</span></div>
          <h2 class="card-title">${esc(tr("lock_title", "Workspace Login Required"))}</h2>
          <p class="status-note">${esc(tr("lock_desc", "Local operator authentication is enabled for this Findix365 database."))}</p>
          <button id="lockedSignInBtn" class="btn btn-primary" type="button" style="margin-top:12px">${esc(tr("lock_btn", "Open Operator Sign In"))}</button>
        </div>
      `;
      $("lockedSignInBtn").onclick = () => openAuthModal("login", true);
      return;
    }
    const views = {
      dashboard: renderDashboard,
      assistant: renderAssistant,
      hub: renderHub,
      team: renderTeam,
      inventory: renderInventory,
      crm: renderCrm,
      quotes: renderQuotes,
      erp: renderErp,
      tasks: renderTasks,
      scrape: renderScrape,
      map: renderMap,
      mail: renderMail,
      queue: renderQueue,
      seo: renderSeo,
      compare: renderCompare,
      domain: renderDomain,
      competitors: renderCompetitors,
      chat: renderChat,
      integrations: renderIntegrations,
      settings: renderSettings,
    };
    (views[state.view] || renderDashboard)(root);
    applyDomI18n(root);
    updateModuleGuideBar();
  }

  // ── 1. Dashboard (Matte Reference Layout + Time-Animated Real-Data Charts) ──
  function dbInitials(name) {
    const parts = String(name || "?").trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return "?";
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }

  function dbStageTagClass(stage) {
    const s = String(stage || "New").toLowerCase();
    if (s.includes("won")) return "t-won";
    if (s.includes("lost")) return "t-lost";
    if (s.includes("proposal")) return "t-proposal";
    if (s.includes("discussion")) return "t-discussion";
    if (s.includes("interest")) return "t-interested";
    if (s.includes("follow")) return "t-followup";
    return "t-new";
  }

  function dbParseLeadDate(lead) {
    const raw = String((lead && lead.created_at) || "").trim();
    if (!raw) return null;
    const norm = raw.includes("T") ? raw : raw.replace(" ", "T");
    const dt = new Date(norm);
    return Number.isNaN(dt.getTime()) ? null : dt;
  }

  function dbFilterByRange(leads, rangeKey) {
    if (!rangeKey || rangeKey === "all") return leads;
    const daysMap = { "7d": 7, "30d": 30, "90d": 90, "365d": 365 };
    const days = daysMap[rangeKey];
    if (!days) return leads;
    const cutoff = Date.now() - days * 86400 * 1000;
    return leads.filter((l) => {
      const dt = dbParseLeadDate(l);
      return !dt || dt.getTime() >= cutoff;
    });
  }

  function dbBuildChartSeries(leads, stages, isTr) {
    const dayKeys = new Set();
    const dated = [];
    leads.forEach((l) => {
      const dt = dbParseLeadDate(l);
      if (dt) {
        const y = dt.getFullYear();
        const m = String(dt.getMonth() + 1).padStart(2, "0");
        const d = String(dt.getDate()).padStart(2, "0");
        dayKeys.add(`${y}-${m}-${d}`);
        dated.push({ lead: l, dt, ym: `${y}-${m}`, ymd: `${y}-${m}-${d}` });
      }
    });

    // If records span multiple dates, render an honest time-series (monthly or daily buckets).
    if (dayKeys.size >= 2) {
      const monthKeys = Array.from(new Set(dated.map((x) => x.ym))).sort();
      const useDaily = monthKeys.length < 3 || state.dashRange === "7d" || state.dashRange === "30d";
      const map = new Map();
      dated.forEach((x) => {
        const k = useDaily ? x.ymd : x.ym;
        map.set(k, (map.get(k) || 0) + 1);
      });
      const keys = Array.from(map.keys()).sort().slice(-12);
      const monthsEn = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
      const monthsTr = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];
      const mNames = isTr ? monthsTr : monthsEn;
      let running = 0;
      const points = keys.map((k) => {
        const val = map.get(k) || 0;
        running += val;
        const parts = k.split("-");
        const lbl = useDaily
          ? `${parts[2]} ${mNames[Math.max(0, Number(parts[1]) - 1)] || ""}`
          : `${mNames[Math.max(0, Number(parts[1]) - 1)] || parts[1]} ${parts[0].slice(2)}`;
        return { label: lbl, value: val, trend: running };
      });
      return { mode: "time", points };
    }

    // Single-day batch or empty DB: show honest stage volume sequence (never invent historical bars).
    let running = 0;
    const points = stages.map((st) => {
      const val = leads.filter((l) => (l.stage || "New") === st).length;
      running += val;
      const rawLbl = stageLabel(st);
      const shortMap = {
        "In Discussion": "Discuss",
        "Proposal Sent": "Proposal",
        "Teklif Gönderildi": "Teklif",
        "Follow-Up": "Follow-Up",
        "Interested": "Interest",
      };
      const shortLbl = shortMap[rawLbl] || (rawLbl.length > 10 ? rawLbl.slice(0, 9) + "." : rawLbl);
      return { label: shortLbl, fullLabel: rawLbl, value: val, trend: running };
    });
    return { mode: "stage", points };
  }

  // D3-style monotone cubic spline (no overshooting, pure JS for offline EXE)
  function dbMonotonePath(pts) {
    if (!pts.length) return "";
    if (pts.length === 1) return `M${pts[0].cx.toFixed(1)},${pts[0].ty.toFixed(1)}`;
    const n = pts.length;
    const dx = [];
    const dy = [];
    const m = [];
    for (let i = 0; i < n - 1; i++) {
      dx[i] = Math.max(1e-3, pts[i + 1].cx - pts[i].cx);
      dy[i] = pts[i + 1].ty - pts[i].ty;
      m[i] = dy[i] / dx[i];
    }
    const tangents = [m[0]];
    for (let i = 1; i < n - 1; i++) {
      tangents[i] = m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2;
    }
    tangents[n - 1] = m[n - 2];
    for (let i = 0; i < n - 1; i++) {
      if (Math.abs(m[i]) < 1e-6) {
        tangents[i] = 0;
        tangents[i + 1] = 0;
      } else {
        const a = tangents[i] / m[i];
        const b = tangents[i + 1] / m[i];
        const s = a * a + b * b;
        if (s > 9) {
          const t = 3 / Math.sqrt(s);
          tangents[i] = t * a * m[i];
          tangents[i + 1] = t * b * m[i];
        }
      }
    }
    let d = `M${pts[0].cx.toFixed(1)},${pts[0].ty.toFixed(1)}`;
    for (let i = 0; i < n - 1; i++) {
      const h = dx[i] / 3;
      const c1x = pts[i].cx + h;
      const c1y = pts[i].ty + tangents[i] * h;
      const c2x = pts[i + 1].cx - h;
      const c2y = pts[i + 1].ty - tangents[i + 1] * h;
      d += ` C${c1x.toFixed(1)},${c1y.toFixed(1)} ${c2x.toFixed(1)},${c2y.toFixed(1)} ${pts[i + 1].cx.toFixed(1)},${pts[i + 1].ty.toFixed(1)}`;
    }
    return d;
  }

  function dbRenderCalendarHtml(leads, tasks, isTr) {
    const y = state.calYear;
    const m = state.calMonth;
    const first = new Date(y, m, 1);
    const daysInMonth = new Date(y, m + 1, 0).getDate();
    const startOffset = (first.getDay() + 6) % 7; // Mon=0..Sun=6
    const monthsEn = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
    const monthsTr = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
    const dows = isTr ? ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"] : ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
    const monthPrefix = `${y}-${String(m + 1).padStart(2, "0")}-`;

    const leadByDay = new Map();
    let monthLeads = 0;
    leads.forEach((l) => {
      const raw = String(l.created_at || "").slice(0, 10);
      if (raw.startsWith(monthPrefix)) {
        monthLeads++;
        if (!leadByDay.has(raw)) leadByDay.set(raw, []);
        leadByDay.get(raw).push(l);
      }
    });
    const taskByDay = new Map();
    const todayKey = new Date().toISOString().slice(0, 10);
    let monthTasks = 0, monthDone = 0, monthOverdue = 0;
    tasks.forEach((t) => {
      const raw = String(t.due_date || "").slice(0, 10);
      if (raw.startsWith(monthPrefix)) {
        monthTasks++;
        if (t.status === "Completed") monthDone++;
        else if (raw < todayKey) monthOverdue++;
        if (!taskByDay.has(raw)) taskByDay.set(raw, []);
        taskByDay.get(raw).push(t);
      }
    });

    if (!state.calSelectedDay || !state.calSelectedDay.startsWith(monthPrefix)) {
      const firstActive = Array.from(new Set([...taskByDay.keys(), ...leadByDay.keys()])).sort().pop();
      state.calSelectedDay = firstActive || `${monthPrefix}${String(Math.min(daysInMonth, new Date().getDate())).padStart(2, "0")}`;
    }

    const cells = [];
    for (let i = 0; i < startOffset; i++) cells.push(`<div class="db-cal-cell empty"></div>`);
    for (let d = 1; d <= daysInMonth; d++) {
      const key = `${monthPrefix}${String(d).padStart(2, "0")}`;
      const lc = (leadByDay.get(key) || []).length;
      const tc = (taskByDay.get(key) || []).length;
      const total = lc + tc;
      const lvl = total >= 4 ? "lvl-3" : (total >= 2 ? "lvl-2" : (total === 1 ? "lvl-1" : ""));
      const sel = state.calSelectedDay === key ? "selected" : "";
      cells.push(`<button type="button" class="db-cal-cell ${lvl} ${sel}" data-calday="${key}" title="${esc(tr("cf_open_day_btn", "Plan with Arrows"))}">
        <span class="db-cal-day-num">${d}</span>
        <span class="db-cal-dots">${tc ? `<span class="db-cal-dot" title="${tc} task"></span>` : ""}${lc ? `<span class="db-cal-dot lead" title="${lc} lead"></span>` : ""}</span>
      </button>`);
    }

    const selTasks = taskByDay.get(state.calSelectedDay) || [];
    const selLeads = leadByDay.get(state.calSelectedDay) || [];
    const totalLinks = ((state.bootstrap && state.bootstrap.task_links) || []).length;
    return `
      <section class="db-card db-cal-card" id="dbCalendarCard">
        <div class="db-card-head">
          <div>
            <h2 class="db-card-title">${esc(tr("db_cal_title", "Calendar Evaluation"))}</h2>
            <div class="db-card-sub">${esc(tr("db_cal_sub", "Scheduled tasks & created leads by day"))}</div>
          </div>
          <div class="db-cal-toolbar">
            <button id="dbCalAddDetail" type="button" class="btn btn-primary btn-sm">+ ${isTr ? "Detaylı Plan" : "New Plan"}</button>
            <button id="dbCalOpenFlow" type="button" class="btn btn-secondary btn-sm">${esc(tr("cf_open_btn", "Visual Planner"))}${totalLinks ? ` (${totalLinks})` : ""}</button>
            <a class="btn btn-secondary btn-sm" href="/api/tasks/export.ics" download="findix365_calendar.ics" style="text-decoration:none" title="${isTr ? "Tüm planları Google/Outlook takvimi için .ics indir" : "Export all plans as .ics"}">.ics</a>
            <button id="dbCalPrev" type="button" class="btn btn-secondary btn-sm" title="${esc(tr("db_cal_prev", "Previous month"))}">&lsaquo;</button>
            <span class="db-cal-month-lbl">${esc((isTr ? monthsTr : monthsEn)[m])} ${y}</span>
            <button id="dbCalNext" type="button" class="btn btn-secondary btn-sm" title="${esc(tr("db_cal_next", "Next month"))}">&rsaquo;</button>
          </div>
        </div>
        <div class="db-cal-layout">
          <div>
            <div class="db-cal-stats">
              <div class="db-cal-stat"><span>${esc(tr("db_cal_leads", "Leads"))}</span><strong>${monthLeads}</strong></div>
              <div class="db-cal-stat"><span>${esc(tr("db_cal_tasks", "Tasks Due"))}</span><strong>${monthTasks}</strong></div>
              <div class="db-cal-stat"><span>${esc(tr("db_cal_done", "Completed"))}</span><strong>${monthDone}</strong></div>
              <div class="db-cal-stat"><span>${esc(tr("db_cal_overdue", "Overdue"))}</span><strong>${monthOverdue}</strong></div>
            </div>
            <div class="db-cal-grid">
              ${dows.map((dw) => `<div class="db-cal-dow">${dw}</div>`).join("")}
              ${cells.join("")}
            </div>
          </div>
          <div class="db-cal-detail">
            <div class="db-cal-detail-head">
              <div class="db-cal-detail-title">${esc(state.calSelectedDay)}</div>
              <div style="display:flex;gap:4px">
                <button id="dbCalAddDay" type="button" class="btn btn-primary btn-sm">+ ${isTr ? "Plan" : "Add"}</button>
                <button id="dbCalPlanDay" type="button" class="btn btn-secondary btn-sm">${esc(tr("cf_open_day_btn", "Plan with Arrows"))} &rarr;</button>
              </div>
            </div>
            ${selTasks.map((t) => {
              const tTypeMap = isTr ? { task: "Görev", call: "Arama", meeting: "Toplantı", email: "E-posta", visit: "Saha", whatsapp: "WhatsApp" } : { task: "Task", call: "Call", meeting: "Meeting", email: "Email", visit: "Visit", whatsapp: "WhatsApp" };
              const tTypeLbl = tTypeMap[t.activity_type || "task"] || tTypeMap.task;
              const tTime = t.start_time ? (t.end_time ? `${t.start_time}–${t.end_time}` : t.start_time) : "";
              const rem = Number(t.reminder_minutes || 0);
              const recMap = isTr ? { daily: "Günlük", weekly: "Haftalık", monthly: "Aylık" } : { daily: "Daily", weekly: "Weekly", monthly: "Monthly" };
              const rec = (t.recurrence && t.recurrence !== "none") ? (recMap[t.recurrence] || t.recurrence) : "";
              return `<div class="db-cal-item" draggable="true" data-drag-task-id="${Number(t.id)}" data-edit-task="${Number(t.id)}" title="${isTr ? "Tıkla: düzenle · Sürükle: başka güne taşı" : "Click to edit · Drag onto any day to reschedule"}">
                <div class="db-cal-item-top">
                  <strong>${esc(t.title)}</strong>
                  <button type="button" class="cal-wa-mini" data-task-wa="${Number(t.id)}" title="${isTr ? "WhatsApp grubuna gönder" : "Share to WhatsApp group"}">WA</button>
                </div>
                <div class="db-cal-item-badges">
                  <span class="cal-mini-pill">${esc(tTypeLbl)}</span>
                  ${tTime ? `<span class="cal-mini-pill">${esc(tTime)}</span>` : ""}
                  ${rem > 0 ? `<span class="cal-mini-pill alarm">${rem >= 1440 ? (isTr ? "1g" : "1d") : (rem >= 60 ? `${Math.round(rem / 60)}s` : `${rem}dk`)}</span>` : ""}
                  ${rec ? `<span class="cal-mini-pill">${esc(rec)}</span>` : ""}
                </div>
                <small>${esc(t.owner_user ? "@" + t.owner_user : (t.company || tr("dash_general", "General")))}${t.group_name ? " · #" + esc(t.group_name) : ""} · ${esc(prioLabel(t.priority || "Normal"))}</small>
              </div>`;
            }).join("")}
            ${selLeads.map((l) => `<div class="db-cal-item dash-open-lead" data-bname="${esc(l.business_name)}"><strong>${esc(l.business_name)}</strong><small>${esc(stageLabel(l.stage || "New"))} · ${esc(l.email || l.phone || "-")}</small></div>`).join("")}
            ${!selTasks.length && !selLeads.length ? `<div class="db-card-sub" style="padding:18px 4px">${esc(tr("db_cal_empty_day", "No records or tasks scheduled for this date."))}</div>` : ""}
          </div>
        </div>
      </section>
    `;
  }

  function dbExtractRegion(lead) {
    const raw = String(lead.city || lead.address || "").trim();
    if (!raw) return null;
    const parts = raw.split(/[,/\-]/).map((p) => p.trim()).filter(Boolean);
    const candidate = parts.length > 1 ? parts[parts.length - 1] : parts[0];
    const clean = candidate.replace(/\d+/g, "").trim();
    return clean.length >= 2 ? clean.slice(0, 22) : null;
  }

  function dbRenderRegionMapSvg(regionRows, isDark) {
    const wm = window.FINDIX_WORLD_MAP || { cols: 76, rows: 36, latMax: 82, latMin: -58, dots: [] };
    const dotFill = isDark ? "#2a3446" : "#bdd0ea";
    const ringFill = isDark ? "#5d8ae0" : "#3461b8";
    const ringHalo = isDark ? "rgba(93,138,224,0.22)" : "rgba(52,97,184,0.16)";
    const lineStroke = isDark ? "rgba(93,138,224,0.34)" : "rgba(52,97,184,0.26)";
    const cell = 6;
    const vw = wm.cols * cell;
    const vh = wm.rows * cell;
    const proj = (lon, lat) => {
      const clampedLat = Math.max(wm.latMin, Math.min(wm.latMax, lat));
      return [
        ((lon + 180) / 360) * (vw - cell) + cell / 2,
        ((wm.latMax - clampedLat) / (wm.latMax - wm.latMin)) * (vh - cell) + cell / 2,
      ];
    };
    const hubs = [
      { key: "istanbul", match: /istanbul|i̇stanbul|bursa|turkey|türkiye/i, lon: 29.0, lat: 41.0 },
      { key: "ankara", match: /ankara|konya|kayseri|eskisehir|eskişehir/i, lon: 32.8, lat: 39.9 },
      { key: "izmir", match: /izmir|i̇zmir|antalya|muğla|aydin|aydın/i, lon: 27.1, lat: 38.4 },
      { key: "germany", match: /berlin|münchen|munich|germany|almanya|hamburg|frankfurt/i, lon: 13.4, lat: 52.5 },
      { key: "uk", match: /london|londra|uk|united kingdom|manchester/i, lon: -0.1, lat: 51.5 },
      { key: "france", match: /paris|france|fransa|lyon/i, lon: 2.35, lat: 48.85 },
      { key: "netherlands", match: /amsterdam|rotterdam|netherlands|hollanda/i, lon: 4.9, lat: 52.37 },
      { key: "italy", match: /milano|milan|rome|roma|italy|italya/i, lon: 9.2, lat: 45.46 },
      { key: "spain", match: /madrid|barcelona|spain|ispanya/i, lon: -3.7, lat: 40.4 },
      { key: "mena", match: /dubai|abu dhabi|uae|riyadh|doha|cairo/i, lon: 55.27, lat: 25.2 },
      { key: "usa", match: /new york|usa|abd|united states|chicago|miami|california|texas/i, lon: -74.0, lat: 40.7 },
      { key: "canada", match: /toronto|canada|kanada|vancouver/i, lon: -79.4, lat: 43.65 },
      { key: "japan", match: /tokyo|japan|japonya|osaka/i, lon: 139.7, lat: 35.7 },
      { key: "singapore", match: /singapore|singapur/i, lon: 103.8, lat: 1.35 },
      { key: "india", match: /india|mumbai|delhi|hindistan/i, lon: 72.8, lat: 19.1 },
    ];
    const dotCircles = (wm.dots || []).map(([r, xs]) =>
      xs.map((c) => `<circle cx="${(c * cell + cell / 2).toFixed(1)}" cy="${(r * cell + cell / 2).toFixed(1)}" r="1.85" fill="${dotFill}"/>`).join("")
    ).join("");
    const activePts = [];
    (regionRows || []).forEach((r) => {
      const hit = hubs.find((h) => h.match.test(r.label));
      if (hit && !activePts.find((p) => p.key === hit.key)) {
        const [px, py] = proj(hit.lon, hit.lat);
        activePts.push({ ...hit, x: px, y: py, count: r.count, label: r.label });
      }
    });
    const pts = activePts.length ? activePts : [
      { key: "tr", x: proj(29.0, 41.0)[0], y: proj(29.0, 41.0)[1], count: 0, label: "TR" },
      { key: "eu", x: proj(13.4, 52.5)[0], y: proj(13.4, 52.5)[1], count: 0, label: "EU" },
      { key: "mena", x: proj(55.3, 25.2)[0], y: proj(55.3, 25.2)[1], count: 0, label: "MENA" },
    ];
    const lines = pts.length > 1
      ? pts.slice(1).map((p) => `<path d="M${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)} Q${((pts[0].x + p.x) / 2).toFixed(1)},${(Math.min(pts[0].y, p.y) - 18).toFixed(1)} ${p.x.toFixed(1)},${p.y.toFixed(1)}" fill="none" stroke="${lineStroke}" stroke-width="1.2" stroke-dasharray="3 3"/>`).join("")
      : "";
    const markers = pts.map((p) => {
      const rad = p.count > 0 ? Math.min(13, 7 + Math.sqrt(p.count) * 2.2) : 6.5;
      return `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${rad.toFixed(1)}" fill="${ringHalo}"/>` +
        `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${p.count > 0 ? 4.2 : 3}" fill="${ringFill}" stroke="${isDark ? "#080f24" : "#eaf2fd"}" stroke-width="1.4"><title>${esc(p.label)}${p.count ? `: ${p.count}` : ""}</title></circle>`;
    }).join("");
    return `<svg class="vz-map-svg" viewBox="0 0 ${vw} ${vh}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="World map distribution">
      <g>${dotCircles}</g>
      ${lines}
      ${markers}
    </svg>`;
  }

  function renderDashboard(root) {
    const bs = state.bootstrap;
    const isTr = currentLang() === "tr";
    const isDark = (document.documentElement.getAttribute("data-theme") || state.theme) === "dark";
    const allLeads = filteredLeads();
    const leads = dbFilterByRange(allLeads, state.dashRange);
    const allTasks = Array.isArray(bs.tasks) ? bs.tasks : [];
    const stages = bs.stages || ["New", "Interested", "In Discussion", "Proposal Sent", "Follow-Up", "Won", "Lost"];

    // Calm neutral steel-blue & slate analytics palette (zero green, zero orange)
    const calmStagePalette = isDark
      ? {
          New: "#526580",
          Interested: "#3b6eb5",
          "In Discussion": "#5086cc",
          "Proposal Sent": "#6d74b8",
          "Follow-Up": "#487ca8",
          Won: "#2e5fb3",
          Lost: "#8e5566",
        }
      : {
          New: "#64748b",
          Interested: "#4b72b8",
          "In Discussion": "#5f8be0",
          "Proposal Sent": "#7a74c4",
          "Follow-Up": "#5476a8",
          Won: "#3461b8",
          Lost: "#965868",
        };
    const hbarPalette = isDark
      ? ["#2e5fb3", "#5086cc", "#3b6eb5", "#6d74b8", "#487ca8", "#74a4db", "#8e5566"]
      : ["#3461b8", "#5f8be0", "#4b72b8", "#7a74c4", "#5476a8", "#7398db", "#965868"];
    const stageColor = (st) => calmStagePalette[st] || (isDark ? "#5086cc" : "#6e90c9");

    const hotCount = leads.filter((l) => Number(l.score || 0) >= 70).length;
    const activeDeals = leads.filter((l) => (l.stage || "New") !== "Lost");
    const wonLeads = leads.filter((l) => (l.stage || "New") === "Won");
    const pipelineValue = activeDeals.reduce((sum, l) => sum + Number(l.estimated_value || 0), 0);
    const wonValue = wonLeads.reduce((sum, l) => sum + Number(l.estimated_value || 0), 0);
    const avgScore = leads.length ? Math.round(leads.reduce((s, l) => s + Number(l.score || 0), 0) / leads.length) : 0;
    const totalPct = allLeads.length ? Math.round((leads.length / allLeads.length) * 100) : 0;
    const hotPct = leads.length ? Math.round((hotCount / leads.length) * 100) : 0;
    const winPct = leads.length ? Math.round((wonLeads.length / leads.length) * 100) : 0;

    const plan = (bs.auth && bs.auth.plan) || {};
    const usedSeats = Number(plan.active_users || (bs.auth && Array.isArray(bs.auth.users) ? bs.auth.users.length : 1) || 1);
    const maxSeats = Number(plan.free_seat_limit || plan.max_seats || 5);

    const users = (bs.auth && Array.isArray(bs.auth.users) && bs.auth.users.length)
      ? bs.auth.users.slice(0, 3)
      : [{ display_name: bs.active_company || "FX", username: "admin" }];

    const recentLeads = leads.slice().sort((a, b) => Number(b.id || 0) - Number(a.id || 0)).slice(0, 5);
    const recentDeals = leads.slice().sort((a, b) => {
      const va = Number(a.estimated_value || 0);
      const vb = Number(b.estimated_value || 0);
      if (vb !== va) return vb - va;
      const sa = Number(b.score || 0) - Number(a.score || 0);
      if (sa !== 0) return sa;
      return Number(a.id || 0) - Number(b.id || 0);
    }).slice(0, 5);

    const stageCounts = stages.map((st, idx) => ({
      stage: st,
      count: leads.filter((l) => (l.stage || "New") === st).length,
      color: stageColor(st) || hbarPalette[idx % hbarPalette.length],
    }));
    const pipeTotal = Math.max(1, stageCounts.reduce((a, b) => a + b.count, 0));
    const maxStageCnt = Math.max(1, ...stageCounts.map((s) => s.count));

    // Region / City breakdown from real SQLite leads
    const regionMap = new Map();
    leads.forEach((l) => {
      const r = dbExtractRegion(l) || (isTr ? "Belirtilmedi" : "Unspecified");
      regionMap.set(r, (regionMap.get(r) || 0) + 1);
    });
    const regionRows = Array.from(regionMap.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([label, count]) => ({ label, count }));

    // 12-Month real SQLite Lead + Task comparison bars
    const monthsTr = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];
    const monthsEn = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const mLabels = isTr ? monthsTr : monthsEn;
    const mLeads = new Array(12).fill(0);
    const mHot = new Array(12).fill(0);
    const mTasks = new Array(12).fill(0);
    allLeads.forEach((l) => {
      const d = dbParseLeadDate(l);
      if (d) {
        const mi = d.getMonth();
        mLeads[mi] += 1;
        if (Number(l.score || 0) >= 70) mHot[mi] += 1;
      }
    });
    allTasks.forEach((t) => {
      const raw = t.due_date || t.created_at || "";
      const m = String(raw).match(/^(\d{4})-(\d{2})/);
      if (m) {
        const mi = Math.max(0, Math.min(11, Number(m[2]) - 1));
        mTasks[mi] += 1;
      }
    });
    const maxMonth = Math.max(1, ...mLeads.map((v, i) => Math.max(v, mTasks[i])));
    const mSvgW = 540, mSvgH = 166, mPadL = 28, mPadR = 10, mPadT = 14, mPadB = 28;
    const mPlotW = mSvgW - mPadL - mPadR, mPlotH = mSvgH - mPadT - mPadB;
    const mStep = mPlotW / 12;
    const mBarW = Math.min(18, Math.max(8, mStep * 0.42));
    const mTrackCol = isDark ? "rgba(100, 128, 170, 0.26)" : "#dce6f5";
    const mActiveCol = isDark ? "#5086cc" : "#3461b8";
    const mGridCol = isDark ? "rgba(148, 163, 184, 0.12)" : "#e3ebf5";
    const mAxisCol = isDark ? "#94a3b8" : "#566a85";
    const mBarsSvg = mLabels.map((lbl, i) => {
      const cx = mPadL + mStep * i + mStep / 2;
      const totH = Math.max(mLeads[i] > 0 ? 8 : 3, (mLeads[i] / maxMonth) * mPlotH);
      const hotVal = Math.max(mHot[i], mTasks[i]);
      const hotH = Math.max(hotVal > 0 ? 6 : 0, (hotVal / maxMonth) * mPlotH);
      const yTot = mPadT + mPlotH - totH;
      const yHot = mPadT + mPlotH - hotH;
      const tipTxt = `${lbl}: ${mLeads[i]} ${isTr ? "kayıt" : "leads"}, ${mHot[i]} ${isTr ? "sıcak" : "hot"}, ${mTasks[i]} ${isTr ? "görev" : "tasks"}`;
      return `<rect class="db-bar" data-lbl="${esc(lbl)}" data-val="${mLeads[i]}" data-trend="${hotVal}" x="${(cx - mBarW / 2).toFixed(1)}" y="${yTot.toFixed(1)}" width="${mBarW.toFixed(1)}" height="${totH.toFixed(1)}" rx="2" fill="${mTrackCol}"><title>${esc(tipTxt)}</title></rect>` +
        (hotH > 0 ? `<rect x="${(cx - mBarW / 2).toFixed(1)}" y="${yHot.toFixed(1)}" width="${mBarW.toFixed(1)}" height="${hotH.toFixed(1)}" rx="2" fill="${mActiveCol}"><title>${esc(tipTxt)}</title></rect>` : "") +
        `<text x="${cx.toFixed(1)}" y="${mSvgH - 9}" text-anchor="middle" font-size="10" fill="${mAxisCol}">${lbl}</text>`;
    }).join("");
    const mGridSvg = [0, 0.5, 1].map((f) => {
      const y = mPadT + mPlotH * (1 - f);
      const v = Math.round(maxMonth * f);
      return `<line x1="${mPadL}" y1="${y.toFixed(1)}" x2="${mSvgW - mPadR}" y2="${y.toFixed(1)}" stroke="${mGridCol}" stroke-dasharray="3 3"/>` +
        `<text x="${mPadL - 6}" y="${(y + 3).toFixed(1)}" text-anchor="end" font-size="9.5" fill="${mAxisCol}">${v}</text>`;
    }).join("");

    // Real SQLite Day-of-Week x 12-Month Activity Heatmap (ZERO GREEN: slate -> steel indigo -> electric indigo -> cyan)
    const dowLabels = isTr ? ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"] : ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
    const hmMatrix = Array.from({ length: 7 }, () => new Array(12).fill(0));
    allLeads.forEach((l) => {
      const d = dbParseLeadDate(l);
      if (d) {
        const dow = (d.getDay() + 6) % 7;
        hmMatrix[dow][d.getMonth()] += 1;
      }
    });
    allTasks.forEach((t) => {
      const raw = t.due_date || t.created_at || "";
      const parsed = raw ? new Date(String(raw).replace(" ", "T")) : null;
      if (parsed && !Number.isNaN(parsed.getTime())) {
        const dow = (parsed.getDay() + 6) % 7;
        hmMatrix[dow][parsed.getMonth()] += 1;
      }
    });
    const hmColor = (cnt) => {
      if (cnt <= 0) return isDark ? "#131c31" : "#eaedf4";
      if (cnt === 1) return isDark ? "#1e3a66" : "#c5d3ea";
      if (cnt <= 3) return isDark ? "#2d5a9e" : "#5a82cc";
      return isDark ? "#4f82c9" : "#3461b8";
    };
    const hmGridHtml = dowLabels.map((dl, rIdx) => {
      const cells = hmMatrix[rIdx].map((cnt, cIdx) => {
        const tt = `${dl} · ${mLabels[cIdx]}: ${cnt} ${isTr ? "aktivite" : "events"}`;
        return `<div class="vz-hm-cell" style="background:${hmColor(cnt)}" title="${esc(tt)}"></div>`;
      }).join("");
      return `<div class="vz-hm-day">${dl}</div>${cells}`;
    }).join("") + `<div></div>${mLabels.map((l) => `<div class="vz-hm-col-lbl">${l}</div>`).join("")}`;

    // Donut Distribution (Stage vs Source — zero green!)
    const distPalette = isDark
      ? ["#2e5fb3", "#5086cc", "#3b6eb5", "#6d74b8", "#487ca8", "#74a4db", "#8e5566"]
      : ["#3461b8", "#5f8be0", "#4b72b8", "#7a74c4", "#5476a8", "#7398db", "#965868"];
    let distItems = [];
    if (state.dashDistMode === "source") {
      const srcMap = new Map();
      leads.forEach((l) => {
        const key = (l.group_name || l.source || "").trim() || tr("db_src_manual", "Direct / Manual");
        srcMap.set(key, (srcMap.get(key) || 0) + 1);
      });
      distItems = Array.from(srcMap.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([label, count], idx) => ({ label, count, color: distPalette[idx % distPalette.length] }));
    } else {
      distItems = stageCounts
        .filter((s) => s.count > 0)
        .map((s) => ({ label: stageLabel(s.stage), count: s.count, color: s.color }));
    }
    const distSum = Math.max(1, distItems.reduce((a, b) => a + b.count, 0));
    const donutR = 64;
    const donutC = 2 * Math.PI * donutR;
    let offset = 0;
    const donutSlices = distItems.map((it, idx) => {
      const frac = it.count / distSum;
      const segLen = Math.max(0, frac * donutC - (distItems.length > 1 ? 3 : 0));
      const pct = Math.round(frac * 100);
      const html = `<circle class="db-donut-seg" data-didx="${idx}" data-pct="${pct}" data-lbl="${esc(it.label)}" cx="90" cy="90" r="${donutR}" stroke="${it.color}" stroke-dasharray="0 ${donutC.toFixed(1)}" data-target-dash="${segLen.toFixed(1)} ${donutC.toFixed(1)}" stroke-dashoffset="${(-offset).toFixed(1)}" />`;
      offset += frac * donutC;
      return html;
    }).join("");
    const topDist = distItems[0] || { label: tr("db_dist_stage", "Stage"), count: 0 };
    const topDistPct = distItems.length ? Math.round((topDist.count / distSum) * 100) : 0;

    root.innerHTML = `
      <div class="vz-heading-bar">
        <div>
          <h1 class="vz-heading-title">${esc(isTr ? "ANALİZ PANELİ" : "ANALYTICS")}</h1>
        </div>
        <div class="db-actions">
          <span class="vz-breadcrumb">Findix365 &rsaquo; <strong>${esc(isTr ? "Genel Bakış" : "Analytics")}</strong></span>
          <div class="db-op-stack" aria-label="Workspace operators">
            ${users.map((u, idx) => `<span class="db-op-dot ${idx === 1 ? "tone-1" : (idx === 2 ? "tone-2" : "")}" title="${esc(u.display_name || u.username || "")}">${esc(dbInitials(u.display_name || u.username || "FX"))}</span>`).join("")}
            <button type="button" id="dbQuickAddBtn" class="db-op-dot plus" title="${esc(tr("btn_new_lead", "+ New Lead"))}">+</button>
          </div>
          <select id="dashRangeSelect" class="db-range-select" aria-label="Dashboard timeframe">
            <option value="7d" ${state.dashRange === "7d" ? "selected" : ""}>${esc(tr("db_range_7d", "Last 7 Days"))}</option>
            <option value="30d" ${state.dashRange === "30d" ? "selected" : ""}>${esc(tr("db_range_30d", "Last 30 Days"))}</option>
            <option value="90d" ${state.dashRange === "90d" ? "selected" : ""}>${esc(tr("db_range_90d", "Last 90 Days"))}</option>
            <option value="365d" ${state.dashRange === "365d" ? "selected" : ""}>${esc(tr("db_range_365d", "This Year"))}</option>
            <option value="all" ${state.dashRange === "all" ? "selected" : ""}>${esc(tr("db_range_all", "All Time"))}</option>
          </select>
          <div class="db-export-wrap">
            <button id="dashExportBtn" type="button" class="btn btn-secondary btn-sm">${esc(tr("db_export", "Export"))} &#9662;</button>
            <div id="dashExportMenu" class="db-export-menu" hidden>
              <button type="button" data-exp="/api/export/crm.csv">${esc(tr("db_export_csv", "Export CSV"))}</button>
              <button type="button" data-exp="/api/export/crm.xlsx">${esc(tr("db_export_xlsx", "Export XLSX"))}</button>
              <button type="button" data-exp="/api/export/crm.json">${esc(tr("db_export_json", "Export JSON"))}</button>
              <button type="button" data-exp="/api/export/database.db">${esc(tr("db_export_db", "Database Backup (.db)"))}</button>
            </div>
          </div>
        </div>
      </div>

      <div class="vz-row-1">
        <div class="vz-left-col">
          <div class="vz-plan-banner">
            <div class="vz-plan-strip">
              <span>${isTr ? `Çalışma alanı: <strong>${usedSeats} / ${maxSeats}</strong> ücretsiz koltuk` : `Workspace seats: <strong>${usedSeats} / ${maxSeats}</strong> free`}</span>
              <button type="button" id="vzOpenSettingsBtn" class="vz-plan-link">${isTr ? "Yönet" : "Manage"}</button>
            </div>
            <div class="vz-plan-body">
              <div>
                <p class="vz-plan-copy">${isTr ? "Açık kaynak yerel <strong>Findix365</strong> CRM &amp; ERP çekirdeği aktif. Müşteri keşfine başlayın." : "Open-source local <strong>Findix365</strong> CRM &amp; ERP engine active. Start discovering leads."}</p>
                <button type="button" id="vzDiscoverBtn" class="vz-plan-btn">${isTr ? "Müşteri Keşfi" : "Discover Leads"}</button>
              </div>
              <svg class="vz-plan-graphic" viewBox="0 0 80 60" fill="none" aria-hidden="true">
                <rect x="6" y="34" width="12" height="20" rx="2" fill="#314269"/>
                <rect x="24" y="24" width="12" height="30" rx="2" fill="#4f6ef7"/>
                <rect x="42" y="16" width="12" height="38" rx="2" fill="#5b7cfa"/>
                <rect x="60" y="8" width="12" height="46" rx="2" fill="#38bdf8"/>
              </svg>
            </div>
          </div>

          <div class="vz-kpi-2x2">
            <div class="vz-kpi-card">
              <div style="min-width:0">
                <div class="vz-kpi-lbl">${esc(tr("kpi_total_leads", "Total Leads"))}</div>
                <div class="vz-kpi-val">${leads.length}</div>
                <div class="vz-kpi-meta"><span class="vz-delta-pill">${totalPct}%</span><span>${esc(tr("db_kpi_of_total", "of total"))} (${allLeads.length})</span></div>
              </div>
              <span class="vz-kpi-circle c-violet" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
              </span>
            </div>

            <div class="vz-kpi-card">
              <div style="min-width:0">
                <div class="vz-kpi-lbl">${esc(tr("kpi_hot_leads", "Hot Leads (70+)"))}</div>
                <div class="vz-kpi-val">${hotCount}</div>
                <div class="vz-kpi-meta"><span class="vz-delta-pill cyan">${hotPct}%</span><span>${esc(tr("db_kpi_in_range", "in period"))}</span></div>
              </div>
              <span class="vz-kpi-circle c-cyan" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>
              </span>
            </div>

            <div class="vz-kpi-card">
              <div style="min-width:0">
                <div class="vz-kpi-lbl">${esc(tr("db_kpi_opps", "Pipeline Value"))}</div>
                <div class="vz-kpi-val">${esc(formatUsd(pipelineValue))}</div>
                <div class="vz-kpi-meta"><span class="vz-delta-pill violet">${activeDeals.length}</span><span>${esc(tr("db_kpi_active_deals", "active deals"))}</span></div>
              </div>
              <span class="vz-kpi-circle c-steel" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15.5 14"/></svg>
              </span>
            </div>

            <div class="vz-kpi-card">
              <div style="min-width:0">
                <div class="vz-kpi-lbl">${esc(tr("db_kpi_won", "Closed Won"))}</div>
                <div class="vz-kpi-val">${wonValue > 0 ? esc(formatUsd(wonValue)) : wonLeads.length}</div>
                <div class="vz-kpi-meta"><span class="vz-delta-pill">${winPct}%</span><span>${esc(tr("db_kpi_win_rate", "win rate"))}</span></div>
              </div>
              <span class="vz-kpi-circle c-indigo" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
              </span>
            </div>
          </div>
        </div>

        <section class="vz-card">
          <div class="vz-card-head">
            <h2 class="vz-card-title">${isTr ? "Bölge Dağılımı" : "Leads by Region"}</h2>
            <button type="button" id="vzOpenMapBtn" class="vz-chip-btn">${isTr ? "3D Harita" : "3D Map"}</button>
          </div>
          <div class="vz-map-box">
            ${dbRenderRegionMapSvg(regionRows, isDark)}
            <div style="text-align:right;font-size:9.5px;color:var(--fx-muted);margin-top:2px;opacity:0.75">Natural Earth · OpenStreetMap</div>
          </div>
          <table class="vz-mini-tbl">
            <thead><tr><th>${isTr ? "Bölge / Şehir" : "Region / City"}</th><th>${isTr ? "Kayıt" : "Leads"}</th><th>${isTr ? "Pay" : "Share"}</th></tr></thead>
            <tbody>
              ${
                regionRows.length
                  ? regionRows.map((r) => `<tr><td><strong>${esc(r.label)}</strong></td><td>${r.count}</td><td>${Math.round((r.count / Math.max(1, leads.length)) * 100)}%</td></tr>`).join("")
                  : `<tr><td colspan="3" style="text-align:center;color:var(--fx-muted)">${isTr ? "Konumlu kayıt bekleniyor" : "No regional leads yet"}</td></tr>`
              }
            </tbody>
          </table>
        </section>

        <section class="vz-card">
          <div class="vz-card-head">
            <h2 class="vz-card-title">${isTr ? "Aşamalara Göre Kayıt" : "Leads by Stage"}</h2>
            <button type="button" id="vzStageAllBtn" class="vz-chip-btn active">CRM</button>
          </div>
          <div class="vz-hbar-list">
            ${stageCounts.map((s) => {
              const pct = s.count > 0 ? Math.max(8, Math.round((s.count / maxStageCnt) * 100)) : 2;
              return `<div class="vz-hbar-row">
                <span class="vz-hbar-lbl" title="${esc(stageLabel(s.stage))}">${esc(stageLabel(s.stage))}</span>
                <div class="vz-hbar-track"><div class="vz-hbar-fill db-kpi-fill" data-target-w="${pct}%" style="background:${s.color}"></div></div>
                <span class="vz-hbar-val">${s.count}</span>
              </div>`;
            }).join("")}
          </div>
        </section>
      </div>

      <div class="vz-row-2">
        <section class="vz-card" id="dbLeadsChartCard">
          <div class="vz-card-head">
            <div>
              <h2 class="vz-card-title">${isTr ? "Aylık Müşteri &amp; Görev Metrikleri" : "Lead &amp; Task Metrics"}</h2>
              <div class="db-card-sub">${isTr ? "Aylık kayıt zamanları (12 ay)" : "Monthly record activity (12 months)"}</div>
            </div>
            <span class="vz-chip-btn active">${allLeads.length}</span>
          </div>
          <div class="vz-metrics-strip">
            <div class="vz-metric-cell">
              <div class="vz-metric-val">${activeDeals.length}</div>
              <div class="vz-metric-lbl">${isTr ? "Aktif Fırsat" : "Active Deals"}</div>
            </div>
            <div class="vz-metric-cell">
              <div class="vz-metric-val">${winPct}%</div>
              <div class="vz-metric-lbl">${isTr ? "Dönüşüm Oranı" : "Win Rate"}</div>
            </div>
            <div class="vz-metric-cell">
              <div class="vz-metric-val">${avgScore}</div>
              <div class="vz-metric-lbl">${isTr ? "Ort. Skor" : "Avg. Score"}</div>
            </div>
          </div>
          <div class="db-chart-wrap">
            <div id="dbChartTip" class="db-chart-tip"></div>
            <svg class="db-chart-svg" viewBox="0 0 ${mSvgW} ${mSvgH}" role="img" aria-label="Monthly lead metrics">
              ${mGridSvg}
              ${mBarsSvg}
            </svg>
            <div class="db-chart-legend">
              <span><span class="db-leg-swatch" style="background:${mActiveCol}"></span>${isTr ? "Sıcak / Görev" : "Hot / Tasks"}</span>
              <span><span class="db-leg-swatch" style="background:${mTrackCol}"></span>${isTr ? "Toplam Kayıt" : "Total Leads"}</span>
            </div>
          </div>
        </section>

        <section class="vz-card">
          <div class="vz-card-head">
            <div>
              <h2 class="vz-card-title">${isTr ? "Aktivite Isı Haritası" : "Activity Heatmap"}</h2>
              <div class="db-card-sub">${isTr ? "Gün × Ay yoğunluğu" : "Day × Month density"}</div>
            </div>
            <div class="vz-heatmap-legend">
              <span><i class="vz-hm-dot" style="background:${isDark ? "#131c31" : "#eaedf4"};border:${isDark ? "1px solid rgba(148,163,184,0.22)" : "0"}"></i>0</span>
              <span><i class="vz-hm-dot" style="background:${isDark ? "#1e3a66" : "#c5d3ea"}"></i>1</span>
              <span><i class="vz-hm-dot" style="background:${isDark ? "#2d5a9e" : "#5a82cc"}"></i>2-3</span>
              <span><i class="vz-hm-dot" style="background:${isDark ? "#4f82c9" : "#3461b8"}"></i>4+</span>
            </div>
          </div>
          <div class="vz-heatmap-grid">
            ${hmGridHtml}
          </div>
        </section>
      </div>

      <div class="db-row-5-7">
        <section class="db-card">
          <div class="db-card-head">
            <h2 class="db-card-title">${esc(tr("db_recent_leads", "Recent Leads"))}</h2>
            <button id="dashViewAllLeads" type="button" class="db-view-btn">${esc(tr("db_view_all", "View All"))} &rsaquo;</button>
          </div>
          <div class="db-lead-list">
            ${
              recentLeads.length
                ? recentLeads.map((l, idx) => `
                  <div class="db-lead-row dash-open-lead" data-bname="${esc(l.business_name)}" tabindex="0" role="button">
                    <span class="db-avatar ${idx % 4 === 1 ? "t1" : (idx % 4 === 2 ? "t2" : (idx % 4 === 3 ? "t3" : ""))}">${esc(dbInitials(l.business_name))}</span>
                    <div style="min-width:0">
                      <div class="db-lead-id">#LED${String(l.id || idx + 1).padStart(4, "0")}</div>
                      <div class="db-lead-name">${esc(l.business_name)}</div>
                    </div>
                    <div style="min-width:0">
                      <div class="db-lead-owner-lbl">${esc(tr("db_lead_owner", "Stage / Owner"))}</div>
                      <div class="db-lead-owner">${esc(l.owner_user || bs.active_company || tr("db_unassigned", "Workspace"))}</div>
                    </div>
                    <span class="db-tag ${dbStageTagClass(l.stage)}">${esc(stageLabel(l.stage || "New"))}</span>
                  </div>`).join("")
                : `<div class="db-empty-hero">
                    <span class="db-empty-icon" aria-hidden="true">
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><line x1="19" y1="8" x2="19" y2="14"/><line x1="22" y1="11" x2="16" y2="11"/></svg>
                    </span>
                    <div class="db-empty-title">${isTr ? "Çalışma alanı hazır" : "Workspace ready"}</div>
                    <div class="db-empty-sub">${isTr ? "İlk müşterinizi ekleyin veya harita/CSV üzerinden toplu kayıt aktarın." : "Add your first prospect or import businesses from maps or CSV."}</div>
                    <div class="db-empty-actions">
                      <button type="button" class="btn btn-primary btn-sm db-empty-new">${esc(tr("btn_new_lead", "+ New Lead"))}</button>
                      <button type="button" class="btn btn-secondary btn-sm db-empty-disc">${isTr ? "Müşteri Keşfi" : "Lead Discovery"}</button>
                    </div>
                  </div>`
            }
          </div>
        </section>

        <section class="db-card">
          <div class="db-card-head">
            <h2 class="db-card-title">${esc(tr("db_dist_title", "Lead Distribution"))}</h2>
            <div class="db-mode-toggle" role="group">
              <button type="button" data-dmode="stage" class="${state.dashDistMode === "stage" ? "active" : ""}">${esc(tr("db_dist_stage", "Stage"))}</button>
              <button type="button" data-dmode="source" class="${state.dashDistMode === "source" ? "active" : ""}">${esc(tr("db_dist_source", "Source"))}</button>
            </div>
          </div>
          <div class="db-donut-layout">
            <div class="db-donut-box">
              <svg class="db-donut-svg" viewBox="0 0 180 180" role="img" aria-label="${esc(tr("db_dist_title", "Lead Distribution"))}">
                <circle cx="90" cy="90" r="${donutR}" fill="none" stroke="${isDark ? "#13204a" : "#f1f5f9"}" stroke-width="22" />
                ${donutSlices}
              </svg>
              <div class="db-donut-center">
                <div id="dbDonutPct" class="db-donut-pct">${topDistPct}%</div>
                <div id="dbDonutLbl" class="db-donut-lbl">${esc(topDist.label)}</div>
              </div>
            </div>
            <div class="db-donut-legend">
              ${
                distItems.length
                  ? distItems.map((it, idx) => {
                      const pct = Math.round((it.count / distSum) * 100);
                      return `<div class="db-donut-leg-row" data-didx="${idx}" data-pct="${pct}" data-lbl="${esc(it.label)}">
                        <span class="db-pipe-left"><span class="db-dot" style="background:${it.color}"></span><span>${esc(it.label)}</span></span>
                        <strong>${pct}%</strong>
                      </div>`;
                    }).join("")
                  : `<div class="empty-box">${esc(tr("dash_empty_leads", "No leads yet."))}</div>`
              }
            </div>
          </div>
        </section>
      </div>

      <div class="db-row-8-4">
        <section class="db-card">
          <div class="db-card-head">
            <h2 class="db-card-title">${esc(tr("db_recent_deals", "Recent Deals"))}</h2>
            <button id="dashViewAllDeals" type="button" class="db-view-btn">${esc(tr("db_view_all", "View All"))} &rsaquo;</button>
          </div>
          <div class="table-wrap">
            <table class="db-table">
              <thead>
                <tr>
                  <th>${esc(tr("db_col_id", "ID"))}</th>
                  <th>${esc(tr("db_col_deal", "Deal Name"))}</th>
                  <th>${esc(tr("db_col_stage", "Stage"))}</th>
                  <th>${esc(tr("db_col_prob", "Score / Prob."))}</th>
                  <th>${esc(tr("db_col_value", "Value"))}</th>
                </tr>
              </thead>
              <tbody>
                ${
                  recentDeals.length
                    ? recentDeals.map((l, idx) => `
                      <tr class="dash-open-lead" data-bname="${esc(l.business_name)}">
                        <td class="db-id-cell">#${isTr ? "FRS" : "DL"}${String(l.id || idx + 1).padStart(4, "0")}</td>
                        <td><strong>${esc(l.business_name)}</strong></td>
                        <td><span class="db-tag ${dbStageTagClass(l.stage)}">${esc(stageLabel(l.stage || "New"))}</span></td>
                        <td style="font-variant-numeric:tabular-nums">${Math.min(100, Math.max(0, Number(l.score || 0)))}%</td>
                        <td style="font-variant-numeric:tabular-nums">${Number(l.estimated_value || 0) > 0 ? esc(formatUsd(l.estimated_value)) : "-"}</td>
                      </tr>`).join("")
                    : `<tr><td colspan="5">${esc(tr("dash_empty_leads", "No leads found yet."))}</td></tr>`
                }
              </tbody>
            </table>
          </div>
        </section>

        <section class="db-card">
          <div class="db-card-head">
            <h2 class="db-card-title">${esc(tr("db_deals_pipeline", "Deals Pipeline"))}</h2>
            <span class="db-count-chip">${leads.length}</span>
          </div>
          <div class="db-pipe-stack" aria-label="Pipeline distribution bar">
            ${stageCounts.filter((s) => s.count > 0).map((s) => `<div class="db-pipe-seg" data-target-w="${Math.max(4, (s.count / pipeTotal) * 100).toFixed(1)}%" style="background:${s.color}" title="${esc(stageLabel(s.stage))}: ${s.count}"></div>`).join("")}
          </div>
          <div class="db-pipe-list">
            ${stageCounts.map((s) => `
              <div class="db-pipe-row">
                <span class="db-pipe-left"><span class="db-dot" style="background:${s.color}"></span><span>${esc(stageLabel(s.stage))}</span></span>
                <span class="db-count-chip">${s.count}</span>
              </div>`).join("")}
          </div>
        </section>
      </div>

      ${dbRenderCalendarHtml(allLeads, allTasks, isTr)}
    `;

    // Wire dashboard quick buttons
    const vzSet = $("vzOpenSettingsBtn");
    if (vzSet) vzSet.onclick = () => navigate("settings");
    const vzDisc = $("vzDiscoverBtn");
    if (vzDisc) vzDisc.onclick = () => navigate("scrape");
    const vzMap = $("vzOpenMapBtn");
    if (vzMap) vzMap.onclick = () => navigate("map");
    const vzStg = $("vzStageAllBtn");
    if (vzStg) vzStg.onclick = () => { state.crmMode = "kanban"; navigate("crm"); };

    // Wire calendar evaluation interactions
    const cPrev = $("dbCalPrev");
    const cNext = $("dbCalNext");
    if (cPrev) cPrev.onclick = () => {
      state.calMonth--;
      if (state.calMonth < 0) { state.calMonth = 11; state.calYear--; }
      renderDashboard(root);
    };
    if (cNext) cNext.onclick = () => {
      state.calMonth++;
      if (state.calMonth > 11) { state.calMonth = 0; state.calYear++; }
      renderDashboard(root);
    };
    root.querySelectorAll("[data-calday]").forEach((btn) => {
      btn.onclick = () => { state.calSelectedDay = btn.dataset.calday; renderDashboard(root); };
      btn.ondblclick = () => { state.calSelectedDay = btn.dataset.calday; openTaskDetailModal(null, btn.dataset.calday); };
      // Drag-and-drop task rescheduling directly onto any day cell!
      btn.addEventListener("dragover", (ev) => {
        if (!state._dragTaskId) return;
        ev.preventDefault();
        btn.classList.add("cal-drop-over");
      });
      btn.addEventListener("dragleave", () => btn.classList.remove("cal-drop-over"));
      btn.addEventListener("drop", async (ev) => {
        ev.preventDefault();
        btn.classList.remove("cal-drop-over");
        const tid = Number(ev.dataTransfer.getData("text/plain") || state._dragTaskId || 0);
        state._dragTaskId = null;
        const targetDate = btn.dataset.calday;
        if (!tid || !targetDate) return;
        try {
          const res = await apiPost("/api/tasks/update", { id: tid, due_date: targetDate });
          state.bootstrap.tasks = res.tasks;
          state.bootstrap.task_links = res.task_links || state.bootstrap.task_links;
          state.bootstrap.open_task_count = res.open_count;
          state.calSelectedDay = targetDate;
          showToast(isTr ? `Plan taşındı: ${targetDate}` : `Rescheduled to ${targetDate}`, "success");
          renderDashboard(root);
        } catch (err) { showToast(err.message, true); }
      });
    });
    root.querySelectorAll("[data-drag-task-id]").forEach((el) => {
      el.addEventListener("dragstart", (ev) => {
        state._dragTaskId = el.dataset.dragTaskId;
        ev.dataTransfer.setData("text/plain", el.dataset.dragTaskId);
        ev.dataTransfer.effectAllowed = "move";
        el.classList.add("is-dragging");
      });
      el.addEventListener("dragend", () => {
        state._dragTaskId = null;
        el.classList.remove("is-dragging");
        root.querySelectorAll(".cal-drop-over").forEach((c) => c.classList.remove("cal-drop-over"));
      });
    });
    const addDetailBtn = $("dbCalAddDetail");
    if (addDetailBtn) addDetailBtn.onclick = () => openTaskDetailModal(null, state.calSelectedDay);
    const addDayBtn = $("dbCalAddDay");
    if (addDayBtn) addDayBtn.onclick = () => openTaskDetailModal(null, state.calSelectedDay);
    const openFlowBtn = $("dbCalOpenFlow");
    if (openFlowBtn) openFlowBtn.onclick = () => openCalFlowPlanner("all");
    const planDayBtn = $("dbCalPlanDay");
    if (planDayBtn) planDayBtn.onclick = () => openCalFlowPlanner("day");
    root.querySelectorAll("[data-edit-task]").forEach((el) => {
      el.onclick = (ev) => {
        if (ev.target.closest("[data-task-wa]")) return;
        const tid = Number(el.dataset.editTask);
        const tObj = ((state.bootstrap && state.bootstrap.tasks) || []).find((x) => Number(x.id) === tid);
        if (tObj) openTaskDetailModal(tObj, tObj.due_date || state.calSelectedDay);
      };
    });
    root.querySelectorAll("[data-task-wa]").forEach((btn) => {
      btn.onclick = (ev) => { ev.stopPropagation(); shareTaskToWhatsApp(Number(btn.dataset.taskWa)); };
    });
    root.querySelectorAll("[data-calflow-focus]").forEach((el) => {
      el.onclick = () => openCalFlowPlanner("day");
    });
    root.querySelectorAll("[data-calnav]").forEach((el) => {
      el.onclick = () => navigate(el.dataset.calnav);
    });

    const rangeSel = $("dashRangeSelect");
    if (rangeSel) rangeSel.onchange = () => { state.dashRange = rangeSel.value; renderDashboard(root); };
    const quickAdd = $("dbQuickAddBtn");
    if (quickAdd) quickAdd.onclick = () => $("btnQuickNewLead").click();

    const expBtn = $("dashExportBtn");
    const expMenu = $("dashExportMenu");
    if (expBtn && expMenu) {
      expBtn.onclick = (ev) => { ev.stopPropagation(); expMenu.hidden = !expMenu.hidden; };
      expMenu.querySelectorAll("[data-exp]").forEach((btn) => {
        btn.onclick = () => { expMenu.hidden = true; window.location.href = btn.dataset.exp; };
      });
    }

    $("dashViewAllLeads").onclick = () => { state.crmMode = "list"; navigate("crm"); };
    $("dashViewAllDeals").onclick = () => { state.crmMode = "kanban"; navigate("crm"); };

    root.querySelectorAll("[data-dmode]").forEach((btn) => {
      btn.onclick = () => { state.dashDistMode = btn.dataset.dmode; renderDashboard(root); };
    });

    root.querySelectorAll(".db-empty-new").forEach((b) => { b.onclick = () => $("btnQuickNewLead").click(); });
    root.querySelectorAll(".db-empty-disc").forEach((b) => { b.onclick = () => navigate("scrape"); });
    root.querySelectorAll(".dash-open-lead").forEach((el) => {
      el.onclick = () => openDrawer(el.dataset.bname);
      el.onkeydown = (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); openDrawer(el.dataset.bname); } };
    });

    const tip = $("dbChartTip");
    const chartCard = $("dbLeadsChartCard");
    if (tip && chartCard) {
      root.querySelectorAll(".db-bar").forEach((bar) => {
        bar.addEventListener("mouseenter", () => {
          const rect = bar.getBoundingClientRect();
          const wrapRect = bar.closest(".db-chart-wrap").getBoundingClientRect();
          tip.textContent = `${bar.dataset.lbl}: ${bar.dataset.val} (${isTr ? "Aktif" : "Active"} ${bar.dataset.trend})`;
          tip.style.left = `${rect.left - wrapRect.left + rect.width / 2}px`;
          tip.style.top = `${Math.max(12, rect.top - wrapRect.top)}px`;
          tip.classList.add("visible");
        });
        bar.addEventListener("mouseleave", () => tip.classList.remove("visible"));
      });
    }

    const dPct = $("dbDonutPct");
    const dLbl = $("dbDonutLbl");
    if (dPct && dLbl) {
      const resetDonut = () => { dPct.textContent = `${topDistPct}%`; dLbl.textContent = topDist.label; };
      root.querySelectorAll("[data-didx]").forEach((el) => {
        el.addEventListener("mouseenter", () => { dPct.textContent = `${el.dataset.pct}%`; dLbl.textContent = el.dataset.lbl; });
        el.addEventListener("mouseleave", resetDonut);
      });
    }

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (chartCard) chartCard.classList.add("db-chart-ready");
        root.querySelectorAll(".db-kpi-fill, .db-pipe-seg").forEach((el) => {
          if (el.dataset.targetW) el.style.width = el.dataset.targetW;
        });
        root.querySelectorAll(".db-donut-seg").forEach((el) => {
          if (el.dataset.targetDash) el.setAttribute("stroke-dasharray", el.dataset.targetDash);
        });
      });
    });
  }

  // ── 2. Mega-Menu Tool Hub ─────────────────────────────────
  function renderHub(root) {
    const isTr = currentLang() === "tr";
    const cats = getHubCategories();
    const activeCat = cats.find((c) => c.id === state.hubCat) || cats[0];
    root.innerHTML = `
      <div class="hub-shell">
        <div class="hub-cats">
          ${cats.map(
            (cat) => `<button type="button" class="hub-cat-pill ${cat.id === activeCat.id ? "active" : ""}" data-hubcat="${cat.id}">
              <span class="hub-icon-plain">${hubSvg(cat.id, 19)}</span>
              <span class="hub-cat-title"><strong>${esc(cat.title)}</strong></span>
              <span class="hub-chevron">&rsaquo;</span>
            </button>`
          ).join("")}
          <button type="button" id="hubSettingsBtn" class="hub-all-link">${isTr ? "Ayarlar ve API Bağlantıları →" : "Settings & API Connections →"}</button>
        </div>
        <div class="hub-detail">
          <div class="hub-detail-head">
            <span class="hub-icon-plain hub-detail-icon">${hubSvg(activeCat.id, 24)}</span>
            <h2 class="hub-detail-title">${esc(activeCat.title)}</h2>
          </div>
          <p class="hub-detail-sub">${esc(activeCat.desc)}</p>
          <div class="hub-sec-label">${isTr ? "Modüller" : "Modules"}</div>
          <div class="hub-grid">
            ${activeCat.tools
              .map(
                (t, idx) => `<button type="button" class="hub-tile" data-tool-idx="${idx}">
                  <div class="hub-tile-title">${esc(t.title)}</div>
                  <div class="hub-tile-desc">${esc(t.desc)}</div>
                </button>`
              )
              .join("")}
          </div>
          <div class="hub-section-divider">
            <span class="hub-sec-label" style="margin:0">${isTr ? "Hızlı İşlemler:" : "Quick Actions:"}</span>
            <button type="button" id="hubQuickNew" class="btn btn-primary btn-sm">${esc(tr("btn_new_lead", "+ New Lead"))}</button>
            <button type="button" id="hubQuickAssistant" class="btn btn-teal btn-sm">${esc(tr("nav_assistant", "AI Assistant"))}</button>
            <button type="button" id="hubQuickQueue" class="btn btn-secondary btn-sm">${isTr ? "Giden Kuyruğunu İncele" : "Inspect Outbox Queue"}</button>
            <button type="button" id="hubQuickCompare" class="btn btn-secondary btn-sm">${isTr ? "Firma Kıyası Başlat" : "Run Site Comparison"}</button>
          </div>
        </div>
      </div>
    `;

    root.querySelectorAll("[data-hubcat]").forEach((b) => {
      b.onclick = () => {
        state.hubCat = b.dataset.hubcat;
        renderHub(root);
      };
    });
    root.querySelectorAll("[data-tool-idx]").forEach((b) => {
      b.onclick = () => {
        const tool = activeCat.tools[Number(b.dataset.toolIdx)];
        if (tool.action) tool.action();
        else if (tool.view) navigate(tool.view);
      };
    });
    $("hubSettingsBtn").onclick = () => navigate("settings");
    $("hubQuickNew").onclick = () => $("btnQuickNewLead").click();
    $("hubQuickAssistant").onclick = () => navigate("assistant");
    $("hubQuickQueue").onclick = () => navigate("queue");
    $("hubQuickCompare").onclick = () => navigate("compare");
  }

  // ── 3. CRM Pipeline (Kanban + Table) ────────────────────────
  function renderCrm(root) {
    const bs = state.bootstrap;
    const all = filteredLeads();
    const selCount = state.selectedLeads.size;

    const groups = Array.from(new Set(all.map((l) => (l.group_name || "").trim()).filter(Boolean))).sort();
    const toolbar = `
      <div class="crm-toolbar">
        <div class="segmented">
          <button type="button" class="${state.crmMode === "kanban" ? "active" : ""}" id="crmModeKanban">${esc(tr("crm_kanban", "Kanban"))}</button>
          <button type="button" class="${state.crmMode === "table" ? "active" : ""}" id="crmModeTable">${esc(tr("crm_list", "List"))}</button>
        </div>
        <div class="toolbar-row">
          <select id="crmStageFilterSel" data-tip="${currentLang() === "tr" ? "Kayıtları satış aşamasına göre filtreler." : "Filter CRM leads by pipeline stage."}" aria-label="Filter leads by stage">
            <option value="All">${esc(tr("crm_all_stages", "All Stages"))}</option>
            ${(bs.stages || []).map((s) => `<option value="${esc(s)}" ${state.crmStageFilter === s ? "selected" : ""}>${esc(stageLabel(s))}</option>`).join("")}
          </select>
          <select id="crmGroupFilterSel" data-tip="${currentLang() === "tr" ? "Kayıtları keşif grubuna veya sektöre göre süzer." : "Filter leads by discovery group or sector."}" aria-label="Filter leads by group">
            <option value="All">${esc(tr("crm_all_groups", "All Groups"))}</option>
            ${groups.map((g) => `<option value="${esc(g)}" ${state.crmGroupFilter === g ? "selected" : ""}>${esc(g)}</option>`).join("")}
          </select>
          <button id="crmSelectGroupBtn" class="btn btn-secondary btn-sm" type="button" data-tip="${currentLang() === "tr" ? "Ekranda süzülen tüm kayıtları toplu işlem için seçer." : "Select all currently filtered leads for bulk actions."}">${esc(tr("crm_select_group", "Select Group"))}</button>
          <button id="crmAddBtn" class="btn btn-primary btn-sm" type="button" data-tip="${esc(tr("tip_new_lead", "Add new CRM lead"))}">${esc(tr("btn_new_lead", "+ New Lead"))}</button>
          <div class="export-group" role="group" aria-label="Export options">
            <button id="crmExportXlsx" class="btn btn-secondary btn-sm" type="button" data-tip="${currentLang() === "tr" ? "Müşteri listesini Excel (.xlsx) tablosu olarak dışa aktarır." : "Export CRM leads as an Excel (.xlsx) workbook."}">XLSX</button>
            <button id="crmExportCsv" class="btn btn-secondary btn-sm" type="button" data-tip="${currentLang() === "tr" ? "Müşteri listesini UTF-8 CSV dosyası olarak indirir." : "Export CRM leads as a UTF-8 CSV file."}">CSV</button>
            <button id="crmExportVcf" class="btn btn-secondary btn-sm" type="button" data-tip="${currentLang() === "tr" ? "Kişileri telefon rehberine uygun vCard (.vcf) olarak indirir." : "Export contacts as a phone-ready vCard (.vcf) address book."}">vCard</button>
            <button id="crmExportJson" class="btn btn-secondary btn-sm" type="button" data-tip="${currentLang() === "tr" ? "Taşınabilir tam CRM JSON yedeği indirir." : "Download portable JSON snapshot of CRM records."}">JSON</button>
            <button id="crmExportAds" class="btn btn-secondary btn-sm" type="button" data-tip="${currentLang() === "tr" ? "E-posta hedef kitle listesini CSV olarak dışa aktarır." : "Export verified email audience CSV."}">${currentLang() === "tr" ? "Kitle CSV" : "Ads CSV"}</button>
            <button id="crmExportDb" class="btn btn-secondary btn-sm" type="button" data-tip="${currentLang() === "tr" ? "Doğrulanmış tam veritabanı yedeğini (.db) indirir." : "Download a verified full database backup (.db)."}">${currentLang() === "tr" ? "DB Yedek" : "DB Backup"}</button>
          </div>
        </div>
      </div>
      ${
        selCount > 0
          ? `<div class="bulk-bar">
              <span class="bulk-bar-info">${selCount} ${esc(tr("crm_selected_suffix", "lead(s) selected"))}</span>
              <div class="toolbar-row">
                <select id="bulkTargetStage">
                  ${(bs.stages || []).map((s) => `<option value="${esc(s)}">${esc(stageLabel(s))}</option>`).join("")}
                </select>
                <button id="bulkMoveBtn" class="btn btn-primary btn-sm" type="button">${esc(tr("crm_move_stage", "Move Stage"))}</button>
                <button id="bulkEnqueueBtn" class="btn btn-teal btn-sm" type="button">${esc(tr("crm_enqueue_mail", "Enqueue Mail"))}</button>
                <button id="bulkDeleteBtn" class="btn btn-danger btn-sm" type="button">${esc(tr("crm_delete", "Delete"))}</button>
                <button id="bulkClearSelBtn" class="btn btn-secondary btn-sm" type="button">${esc(tr("crm_clear", "Clear"))}</button>
              </div>
            </div>`
          : ""
      }
    `;

    const visible = all.filter(
      (l) =>
        (state.crmStageFilter === "All" || (l.stage || "New") === state.crmStageFilter) &&
        (state.crmGroupFilter === "All" || (l.group_name || "").trim() === state.crmGroupFilter)
    );

    if (state.crmMode === "kanban") {
      const stages = state.crmStageFilter === "All" ? bs.stages || [] : [state.crmStageFilter];
      root.innerHTML = `
        ${toolbar}
        <div class="kanban-board">
          ${stages
            .map((st) => {
              const items = visible.filter((l) => (l.stage || "New") === st);
              const color = (bs.stage_colors || {})[st] || "#6b7d96";
              const totalValue = items.reduce((acc, row) => acc + (Number(row.estimated_value) || 0), 0);
              return `<div class="kanban-col" data-drop-stage="${esc(st)}">
                <div class="kanban-col-head-bx" style="--stage-accent:${color};background:${color}">
                  <span class="kanban-stage-title"><span class="kanban-stage-dot"></span>${esc(stageLabel(st))}</span>
                  <span class="kanban-count">${items.length}</span>
                </div>
                <div class="kanban-stage-meta">
                  <div class="kanban-stage-sum">${esc(formatUsd(totalValue))}</div>
                  <button type="button" class="kanban-quick-deal" data-quick-stage="${esc(st)}">${esc(tr("crm_quick_deal", "+ Quick Deal"))}</button>
                </div>
                <div class="kanban-list">
                  ${
                    items
                      .map((l) => {
                        const dealAmt = Number(l.estimated_value || 0);
                        const mailLink = l.email ? `<a class="kanban-mini-ic" href="mailto:${esc(l.email)}" title="${esc(l.email)}">@</a>` : "";
                        const telLink = l.phone ? `<a class="kanban-mini-ic" href="tel:${esc(l.phone)}" title="${esc(l.phone)}">T</a>` : "";
                        return `<div class="kanban-card" draggable="true" data-bname="${esc(l.business_name)}">
                          <div class="kanban-card-title">${esc(l.business_name)}</div>
                          ${dealAmt > 0 ? `<div class="kanban-deal-val">${esc(formatUsd(dealAmt))}</div>` : ""}
                          <div class="kanban-card-meta">${esc(l.email || l.phone || l.address || tr("crm_no_contact", "No contact info"))}</div>
                          <div class="kanban-card-foot">
                            ${scoreBadge(l.score)}
                            <div class="kanban-card-actions">${mailLink}${telLink}</div>
                          </div>
                        </div>`;
                      })
                      .join("") || `<div class="empty-box" style="padding:14px">${esc(tr("crm_empty_stage", "Empty stage"))}</div>`
                  }
                </div>
              </div>`;
            })
            .join("")}
        </div>
      `;
      root.querySelectorAll("[data-quick-stage]").forEach((btn) => {
        btn.onclick = (ev) => {
          ev.stopPropagation();
          $("newLeadForm").reset();
          if ($("nlStage")) $("nlStage").value = btn.dataset.quickStage;
          $("newLeadDialog").showModal();
        };
      });
      root.querySelectorAll(".kanban-card").forEach((card) => {
        card.onclick = (ev) => {
          if (ev.target && ev.target.closest && ev.target.closest(".kanban-mini-ic")) return;
          openDrawer(card.dataset.bname);
        };
        card.ondragstart = (ev) => ev.dataTransfer.setData("text/plain", card.dataset.bname);
      });
      root.querySelectorAll("[data-drop-stage]").forEach((col) => {
        col.ondragover = (ev) => {
          ev.preventDefault();
          col.classList.add("drag-over");
        };
        col.ondragleave = () => col.classList.remove("drag-over");
        col.ondrop = async (ev) => {
          ev.preventDefault();
          col.classList.remove("drag-over");
          const bname = ev.dataTransfer.getData("text/plain");
          if (bname) await moveLeadStage(bname, col.dataset.dropStage);
        };
      });
    } else {
      const sorted = visible.slice().sort((a, b) => {
        const av = a[state.crmSortKey] ?? "";
        const bv = b[state.crmSortKey] ?? "";
        if (typeof av === "number" || typeof bv === "number") return (Number(av) - Number(bv)) * state.crmSortDir;
        return String(av).localeCompare(String(bv)) * state.crmSortDir;
      });
      root.innerHTML = `
        ${toolbar}
        <div class="card">
          <div class="table-wrap">
            <table class="bx-table">
              <thead>
                <tr>
                  <th class="chk-col"><input type="checkbox" id="chkAllLeads" /></th>
                  <th><button class="sort-btn" data-sort="business_name">${esc(tr("th_business", "Business"))}</button></th>
                  <th><button class="sort-btn" data-sort="stage">${esc(tr("th_stage", "Stage"))}</button></th>
                  <th><button class="sort-btn" data-sort="score">${esc(tr("th_score", "Score"))}</button></th>
                  <th>${esc(tr("th_email", "Email"))}</th>
                  <th>${esc(tr("th_phone", "Phone"))}</th>
                  <th>${esc(tr("th_website", "Website"))}</th>
                  <th>${esc(tr("th_actions", "Actions"))}</th>
                </tr>
              </thead>
              <tbody>
                ${sorted
                  .map((l) => {
                    const checked = state.selectedLeads.has(l.business_name) ? "checked" : "";
                    return `<tr class="${checked ? "row-selected" : ""}">
                      <td><input type="checkbox" class="chk-lead" data-bname="${esc(l.business_name)}" ${checked} /></td>
                      <td><strong>${esc(l.business_name)}</strong><div class="approval-meta">${esc(l.address || "")}</div></td>
                      <td>${stageBadge(l.stage)}</td>
                      <td>${scoreBadge(l.score)}</td>
                      <td>${esc(l.email || "-")}</td>
                      <td>${esc(l.phone || "-")}</td>
                      <td>${esc(l.website || "-")}</td>
                      <td><button type="button" class="btn btn-secondary btn-sm btn-row-open" data-bname="${esc(l.business_name)}">${esc(tr("crm_details", "Details"))}</button></td>
                    </tr>`;
                  })
                  .join("") || `<tr><td colspan="8">${currentLang() === "tr" ? "Seçili filtreye uygun CRM kaydı bulunamadı." : "No CRM leads match the current filter."}</td></tr>`}
              </tbody>
            </table>
          </div>
        </div>
      `;
      const chkAll = $("chkAllLeads");
      if (chkAll) {
        chkAll.onchange = () => {
          if (chkAll.checked) sorted.forEach((l) => state.selectedLeads.add(l.business_name));
          else state.selectedLeads.clear();
          renderCrm(root);
        };
      }
      root.querySelectorAll(".chk-lead").forEach((c) => {
        c.onchange = () => {
          if (c.checked) state.selectedLeads.add(c.dataset.bname);
          else state.selectedLeads.delete(c.dataset.bname);
          renderCrm(root);
        };
      });
      root.querySelectorAll("[data-sort]").forEach((b) => {
        b.onclick = () => {
          if (state.crmSortKey === b.dataset.sort) state.crmSortDir *= -1;
          else {
            state.crmSortKey = b.dataset.sort;
            state.crmSortDir = b.dataset.sort === "score" ? -1 : 1;
          }
          renderCrm(root);
        };
      });
      root.querySelectorAll(".btn-row-open").forEach((b) => {
        b.onclick = () => openDrawer(b.dataset.bname);
      });
    }

    $("crmModeKanban").onclick = () => setCrmMode("kanban");
    $("crmModeTable").onclick = () => setCrmMode("table");
    $("crmStageFilterSel").onchange = (e) => {
      state.crmStageFilter = e.target.value;
      renderCrm(root);
    };
    if ($("crmGroupFilterSel")) {
      $("crmGroupFilterSel").onchange = (e) => {
        state.crmGroupFilter = e.target.value;
        renderCrm(root);
      };
    }
    if ($("crmSelectGroupBtn")) {
      $("crmSelectGroupBtn").onclick = () => {
        visible.forEach((l) => state.selectedLeads.add(l.business_name));
        showToast(currentLang() === "tr" ? `${visible.length} kayıt seçildi.` : `Selected ${visible.length} lead(s).`, "info");
        renderCrm(root);
      };
    }
    $("crmAddBtn").onclick = () => $("btnQuickNewLead").click();
    const grpQuery = () => (state.crmGroupFilter && state.crmGroupFilter !== "All" ? `?group=${encodeURIComponent(state.crmGroupFilter)}` : "");
    $("crmExportXlsx").onclick = () => window.open(`/api/export/crm.xlsx${grpQuery()}`, "_blank");
    $("crmExportCsv").onclick = () => window.open(`/api/export/crm.csv${grpQuery()}`, "_blank");
    $("crmExportVcf").onclick = () => window.open("/api/export/contacts.vcf", "_blank");
    $("crmExportJson").onclick = () => window.open("/api/export/crm.json", "_blank");
    $("crmExportAds").onclick = () => window.open("/api/export/ads.csv", "_blank");
    $("crmExportDb").onclick = () => window.open("/api/export/database.db", "_blank");

    if (selCount > 0) {
      $("bulkClearSelBtn").onclick = () => {
        state.selectedLeads.clear();
        renderCrm(root);
      };
      $("bulkMoveBtn").onclick = async () => {
        const target = $("bulkTargetStage").value;
        const res = await apiPost("/api/leads/bulk-stage", {
          names: Array.from(state.selectedLeads),
          stage: target,
        });
        state.bootstrap.leads = res.leads;
        state.selectedLeads.clear();
        showToast(currentLang() === "tr" ? `${res.updated} kayıt '${stageLabel(target)}' aşamasına taşındı.` : `Moved ${res.updated} leads to ${target}.`, "success");
        updateChrome();
        renderCrm(root);
      };
      $("bulkDeleteBtn").onclick = async () => {
        const res = await apiPost("/api/leads/delete", {
          names: Array.from(state.selectedLeads),
        });
        state.bootstrap.leads = res.leads;
        state.selectedLeads.clear();
        showToast(currentLang() === "tr" ? `${res.deleted} kayıt silindi.` : `Deleted ${res.deleted} leads.`);
        updateChrome();
        renderCrm(root);
      };
      $("bulkEnqueueBtn").onclick = async () => {
        const chosen = (state.bootstrap.leads || []).filter(
          (l) => state.selectedLeads.has(l.business_name) && (l.email || "").trim()
        );
        if (!chosen.length) {
          showToast(currentLang() === "tr" ? "Seçili kayıtlarda geçerli e-posta adresi bulunamadı." : "Selected leads do not have email addresses.", true);
          return;
        }
        const res = await apiPost("/api/mail/queue/enqueue", { items: chosen });
        state.bootstrap.queue_status = res.queue || (await apiGet("/api/mail/queue/status"));
        const rep = res.added_report || {};
        showToast(currentLang() === "tr" ? `${rep.added || 0} kayıt giden kutusu kuyruğuna eklendi.` : `Enqueued ${rep.added || 0} leads into Outbox.`, "success");
        updateChrome();
      };
    }
  }

  async function moveLeadStage(businessName, newStage) {
    try {
      const res = await apiPost("/api/leads/stage", { business_name: businessName, stage: newStage });
      state.bootstrap.leads = res.leads;
      showToast(`${businessName} -> ${newStage}`);
      updateChrome();
      renderView();
    } catch (e) {
      showToast(e.message, true);
    }
  }

  async function openDrawer(businessName) {
    const lead = (state.bootstrap.leads || []).find((l) => l.business_name === businessName);
    if (!lead) return;
    state.drawerLead = lead;
    $("drawerBackdrop").hidden = false;
    $("crmDrawer").hidden = false;
    $("drawerTitle").textContent = lead.business_name;
    $("drawerCompanyTag").textContent = `${lead.group_name || "CRM"} | ${scoreBadge(lead.score).replace(/<[^>]+>/g, "")}`;

    $("drawerStageBar").innerHTML = (state.bootstrap.stages || [])
      .map(
        (st) =>
          `<button type="button" class="stage-pill ${(lead.stage || "New") === st ? "active" : ""}" data-dstage="${esc(st)}">${esc(stageLabel(st))}</button>`
      )
      .join("");
    $("drawerStageBar").querySelectorAll("[data-dstage]").forEach((btn) => {
      btn.onclick = async () => {
        await moveLeadStage(lead.business_name, btn.dataset.dstage);
        openDrawer(lead.business_name);
      };
    });

    let timeline = [];
    try {
      const tl = await apiGet(`/api/leads/timeline?business_name=${encodeURIComponent(lead.business_name)}`);
      timeline = tl.timeline || [];
    } catch (_) {}

    const isTr = currentLang() === "tr";
    $("drawerBody").innerHTML = `
      <div class="form-grid">
        <label>${isTr ? "E-posta" : "Email"}<input id="drEmail" type="email" value="${esc(lead.email || "")}" /></label>
        <label>${isTr ? "Telefon" : "Phone"}<input id="drPhone" type="text" value="${esc(lead.phone || "")}" /></label>
        <label>${isTr ? "Web Sitesi" : "Website"}<input id="drWeb" type="text" value="${esc(lead.website || "")}" /></label>
        <label>${isTr ? "Adres" : "Address"}<input id="drAddr" type="text" value="${esc(lead.address || "")}" /></label>
        <label>${isTr ? "Tahmini Değer (₺)" : "Est. Value"}<input id="drValue" type="number" min="0" step="100" value="${esc(lead.estimated_value || 0)}" /></label>
        <label>${isTr ? "Etiketler" : "Tags"}<input id="drTags" type="text" value="${esc(lead.tags || "")}" placeholder="${isTr ? "vip, kurumsal" : "vip, commercial"}" /></label>
      </div>
      <label class="full-label">
        ${isTr ? "Müşteri Notları" : "Account Notes"}
        <textarea id="drNotes" rows="3">${esc(lead.notes || "")}</textarea>
      </label>
      <div class="toolbar-row" style="margin:12px 0">
        <button id="drSaveBtn" class="btn btn-primary btn-sm" type="button">${isTr ? "Kaydet" : "Save Changes"}</button>
        <button id="drAssignTeamBtn" class="btn btn-teal btn-sm" type="button">${isTr ? "Ekip Sohbetinde Ata" : "Assign in Team Chat"}</button>
        <button id="drWaBtn" class="btn btn-success btn-sm" type="button">${isTr ? "WhatsApp Mesajı" : "WhatsApp Link"}</button>
        <button id="drFocusMapBtn" class="btn btn-secondary btn-sm" type="button">${isTr ? "Haritada Göster" : "Locate on Map"}</button>
        <button id="drDelBtn" class="btn btn-danger btn-sm" type="button">${isTr ? "Sil" : "Delete"}</button>
      </div>
      <div class="card card-subtle" style="margin-top:12px">
        <h4 class="card-title" style="margin-bottom:8px">${isTr ? "Etkinlik Geçmişi" : "Activity Timeline"}</h4>
        ${
          timeline.length
            ? timeline
                .map(
                  (t) => `<div class="timeline-item">
                    <div class="timeline-time">${esc(t.created_at || "")} - ${esc(t.event_type || "")}</div>
                    <div class="timeline-text">${esc(t.detail || "")}</div>
                  </div>`
                )
                .join("")
            : `<p class="approval-meta">${isTr ? "Henüz etkinlik kaydı yok." : "No timeline events recorded yet."}</p>`
        }
      </div>
    `;

    $("drSaveBtn").onclick = async () => {
      try {
        const res = await apiPost("/api/leads/update", {
          business_name: lead.business_name,
          stage: lead.stage || "New",
          email: $("drEmail").value,
          phone: $("drPhone").value,
          website: $("drWeb").value,
          address: $("drAddr").value,
          estimated_value: Number($("drValue").value || 0),
          tags: $("drTags").value,
          notes: $("drNotes").value,
        });
        state.bootstrap.leads = res.leads;
        showToast("Lead record updated.", "success");
        updateChrome();
        renderView();
      } catch (e) {
        showToast(e.message, true);
      }
    };
    $("drWaBtn").onclick = async () => {
      try {
        const res = await apiPost("/api/whatsapp/link", {
          business_name: lead.business_name,
          phone: $("drPhone").value || lead.phone,
        });
        window.open(res.url, "_blank");
      } catch (e) {
        showToast(e.message, true);
      }
    };
    $("drAssignTeamBtn").onclick = () => {
      closeDrawer();
      navigate("team");
      const inp = $("tmBodyInput");
      const leadSel = $("tmLead");
      if (leadSel) leadSel.value = lead.business_name;
      if (inp) {
        inp.value = `/task Follow up with ${lead.business_name} #high`;
        inp.focus();
      }
    };
    $("drFocusMapBtn").onclick = async () => {
      await apiPost("/api/map/focus", { name: lead.business_name, lat: lead.lat, lng: lead.lng });
      closeDrawer();
      navigate("map");
    };
    $("drDelBtn").onclick = async () => {
      const res = await apiPost("/api/leads/delete", { business_name: lead.business_name });
      state.bootstrap.leads = res.leads;
      closeDrawer();
      showToast("Lead deleted.");
      updateChrome();
      renderView();
    };
  }

  function closeDrawer() {
    $("drawerBackdrop").hidden = true;
    $("crmDrawer").hidden = true;
    state.drawerLead = null;
  }

  // ── 3B. Internal Team Chat & Single-Source WhatsApp Dispatch ─
  function stopTeamPolling() {
    if (state.teamPollTimer) {
      clearInterval(state.teamPollTimer);
      state.teamPollTimer = null;
    }
  }

  function startTeamPolling() {
    stopTeamPolling();
    state.teamPollTimer = setInterval(async () => {
      if (state.view !== "team" || document.hidden) return;
      try {
        const ch = encodeURIComponent(state.teamChannel || "general");
        const res = await apiGet(`/api/team/state?channel=${ch}`);
        state.bootstrap.team = res;
        const stream = $("teamMessageStream");
        if (stream) {
          stream.innerHTML = renderTeamMessagesHtml(res);
          bindTeamMessageEvents(stream);
        }
      } catch (_) {}
    }, 8000);
  }

  function renderTeamMessagesHtml(teamState) {
    const isTr = currentLang() === "tr";
    const msgs = (teamState && teamState.messages) || [];
    if (!msgs.length) {
      return `<div class="empty-box">${esc(tr("team_empty_msgs", "No messages in this channel yet."))}</div>`;
    }
    const kindTone = (prio) => (prio === "High" ? "badge-danger" : (prio === "Low" ? "badge-muted" : "badge-info"));
    const stTone = (st) => (st === "Completed" ? "badge-ok" : (st === "In Progress" ? "badge-hot" : "badge-muted"));
    const stLbl = (s) => (isTr ? ({ Pending: "Bekliyor", "In Progress": "Devam Ediyor", Completed: "Tamamlandı" }[s] || s) : s);
    return msgs
      .map((m) => {
        const initials = (m.sender_name || m.sender_user || "OP")
          .split(/\s+/)
          .filter(Boolean)
          .slice(0, 2)
          .map((w) => w[0].toUpperCase())
          .join("") || "OP";
        const isAssign = m.message_type === "assignment" || m.task_id;
        const waShareUrl = m.wa_dispatch_text ? `https://api.whatsapp.com/send?text=${encodeURIComponent(m.wa_dispatch_text)}` : "";
        return `<div class="team-msg ${isAssign ? "is-assignment" : ""}">
          <div class="team-msg-avatar">${esc(initials)}</div>
          <div class="team-msg-content">
            <div class="team-msg-head">
              <span class="team-msg-sender">${esc(m.sender_name || m.sender_user)}</span>
              ${isAssign ? `<span class="badge ${kindTone(m.priority)}">${isTr ? "Görev" : "Assignment"} ${m.task_id ? "#" + m.task_id : ""} (${esc(prioLabel(m.priority))})</span>` : ""}
              ${m.assignee ? `<span class="badge badge-info">@${esc(m.assignee)}</span>` : ""}
              ${m.task_status ? `<span class="badge ${stTone(m.task_status)}">${esc(stLbl(m.task_status))}</span>` : ""}
              ${m.due_date ? `<span class="badge badge-muted">${isTr ? "Son:" : "Due"} ${esc(m.due_date)}</span>` : ""}
              ${m.lead_name ? `<span class="badge badge-ok">${esc(m.lead_name)}</span>` : ""}
              <span class="team-msg-time">${esc(m.created_at || "")}</span>
            </div>
            <div class="team-msg-body">${esc(m.body)}</div>
            ${
              (m.task_id || m.wa_dispatch_text)
                ? `<div class="team-dispatch-row">
                    ${
                      m.task_id
                        ? `<select class="tm-task-sel" data-tid="${m.task_id}" aria-label="Task status">
                            ${["Pending", "In Progress", "Completed"]
                              .map((st) => `<option value="${st}" ${(m.task_status || "Pending") === st ? "selected" : ""}>${esc(stLbl(st))}</option>`)
                              .join("")}
                          </select>`
                        : ""
                    }
                    ${m.wa_dispatch_text ? `<button type="button" class="btn btn-secondary btn-sm tm-copy-wa" data-msg="${esc(m.wa_dispatch_text)}">${isTr ? "WA Metni Kopyala" : "Copy WA Msg"}</button>` : ""}
                    ${safeExternalUrl(m.wa_dispatch_url) ? `<a href="${esc(safeExternalUrl(m.wa_dispatch_url))}" target="_blank" rel="noopener noreferrer" class="btn btn-teal btn-sm">${isTr ? "Çalışan WA Aç" : "Open Employee WA"}</a>` : ""}
                    ${safeExternalUrl(waShareUrl) ? `<a href="${esc(safeExternalUrl(waShareUrl))}" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-sm">${isTr ? "WA Grubunda Paylaş" : "Share to WA Group"}</a>` : ""}
                  </div>`
                : ""
            }
          </div>
        </div>`;
      })
      .join("");
  }

  function bindTeamMessageEvents(container) {
    if (!container) return;
    container.querySelectorAll(".tm-task-sel").forEach((sel) => {
      sel.onchange = async () => {
        try {
          const res = await apiPost("/api/tasks/status", { id: Number(sel.dataset.tid), status: sel.value });
          state.bootstrap.tasks = res.tasks;
          state.bootstrap.open_task_count = res.open_count;
          const refreshed = await apiGet(`/api/team/state?channel=${encodeURIComponent(state.teamChannel || "general")}`);
          state.bootstrap.team = refreshed;
          updateChrome();
          renderTeam($("viewRoot"));
          showToast(`Task #${sel.dataset.tid} set to ${sel.value}.`, "success");
        } catch (err) {
          showToast(err.message, true);
        }
      };
    });
    container.querySelectorAll(".tm-copy-wa").forEach((btn) => {
      btn.onclick = async () => {
        const text = btn.dataset.msg || "";
        try {
          await navigator.clipboard.writeText(text);
          showToast("WhatsApp dispatch text copied.", "success");
        } catch (_) {
          showToast("Copy ready: " + text.slice(0, 72));
        }
      };
    });
  }

  function renderTeam(root) {
    const isTr = currentLang() === "tr";
    const bs = state.bootstrap;
    const team = bs.team || { channels: [], active_channel: "general", messages: [], operators: [] };
    const channels = team.channels || [];
    const activeSlug = team.active_channel || state.teamChannel || "general";
    state.teamChannel = activeSlug;
    const activeCh = channels.find((c) => c.slug === activeSlug) || channels[0] || { slug: "general", name: "General HQ", kind: "general", members: [], wa_group_link: "" };
    const operators = team.operators || (bs.auth && bs.auth.users) || [];
    const leads = bs.leads || [];
    const diag = state.lastTeamHealth;

    const kindLabel = (k) =>
      (isTr
        ? { general: "Merkez", company: "Şirket", department: "Departman", whatsapp_bridge: "WA Köprü", custom: "Özel" }[k] || "Grup"
        : { general: "HQ", company: "Workspace", department: "Dept", whatsapp_bridge: "WA Bridge", custom: "Custom" }[k] || "Group");
    const fmtChName = (c) => {
      if (!c) return "";
      const sl = (c.slug || "").toLowerCase();
      if (!isTr) return c.name || sl;
      if (sl === "general") return "Genel Merkez";
      if (sl === "wa-dispatch") return "WhatsApp Ekip Köprüsü";
      if (sl === "dept-sales-outreach") return "Satış ve İletişim";
      if (sl === "dept-operations") return "Operasyon ve Saha";
      if (c.kind === "company" && c.company) return `${c.company} Ekibi`;
      return c.name || sl;
    };
    const fmtChDesc = (c) => {
      if (!c) return "";
      const sl = (c.slug || "").toLowerCase();
      if (!isTr) return c.description || "Internal workspace channel.";
      if (sl === "general") return "Tüm şirket duyuruları, güncellemeler ve tek noktadan görev takibi.";
      if (sl === "wa-dispatch") return "WhatsApp grubu ile bağlı merkezi görev dağıtım kanalı.";
      if (sl === "dept-sales-outreach") return "Yeni müşteri keşfi, değerlendirme ve teklif süreçleri.";
      if (sl === "dept-operations") return "Saha planlama, takip görevleri ve müşteri koordinasyonu.";
      if (c.kind === "company" && c.company) return `${c.company} ekibi ve müşteri kayıtları için otomatik grup.`;
      return c.description || "Şirket içi iletişim ve görev kanalı.";
    };

    root.innerHTML = `
      <div class="team-shell">
        <div class="team-rail">
          <div class="card">
            <div class="card-head">
              <h3 class="card-title">${esc(tr("team_channels", "Team Channels"))}</h3>
              <button id="tmAutoGroupBtn" class="btn btn-secondary btn-sm" type="button">${esc(tr("team_auto_group", "Auto-Group"))}</button>
            </div>
            <div class="team-channel-list">
              ${channels
                .map(
                  (c) => `<button type="button" class="team-ch-btn ${c.slug === activeSlug ? "active" : ""}" data-ch="${esc(c.slug)}">
                    <div class="team-ch-top">
                      <span class="team-ch-name">#${esc(fmtChName(c))}</span>
                      <span class="team-ch-kind">${esc(kindLabel(c.kind))}${c.message_count ? " · " + c.message_count : ""}</span>
                    </div>
                    <div class="team-ch-prev">${esc(c.last_message || fmtChDesc(c))}</div>
                  </button>`
                )
                .join("")}
            </div>
            <div style="margin-top:12px;padding-top:10px;border-top:1px solid #edf1f6">
              <div class="kpi-label" style="margin-bottom:6px">${esc(tr("team_create_group_lbl", "Create Channel / Group"))}</div>
              <input id="tmNewChName" type="text" placeholder="${esc(tr("team_ch_name_ph", "Channel name (e.g. Field Crew)"))}" style="width:100%;margin-bottom:6px" />
              <input id="tmNewChWa" type="url" placeholder="https://chat.whatsapp.com/..." style="width:100%;margin-bottom:6px" />
              <button id="tmAddChBtn" class="btn btn-primary btn-sm" style="width:100%" type="button">${esc(tr("team_create_group_btn", "+ Create Group"))}</button>
            </div>
          </div>

          <div class="card">
            <div class="card-head">
              <h3 class="card-title">${esc(tr("team_health_title", "Line Health Check"))}</h3>
              <button id="tmHealthBtn" class="btn btn-teal btn-sm" type="button">${esc(tr("team_health_btn", "Run Check"))}</button>
            </div>
            <p class="approval-meta">${esc(tr("team_health_desc", "Verify chat persistence, auto-grouped teams, task sync, and WhatsApp dispatch formatting."))}</p>
            ${
              diag
                ? `<div style="margin-top:8px">
                    <div class="badge ${diag.ok ? "badge-ok" : "badge-danger"}">${diag.ok ? (isTr ? "TÜM TESTLER BAŞARILI" : "ALL CHECKS PASSED") : (isTr ? "KONTROL HATASI" : "CHECK FAILED")} (${esc(diag.checked_at || "")})</div>
                    <div class="team-diag-list" style="grid-template-columns:1fr">
                      ${(diag.checks || [])
                        .map(
                          (ck) => `<div class="team-diag-item">
                            <div style="display:flex;justify-content:space-between;gap:6px">
                              <strong>${esc(ck.name)}</strong>
                              <span class="badge ${ck.ok ? "badge-ok" : "badge-danger"}">${ck.ok ? "OK" : (isTr ? "HATA" : "FAIL")}</span>
                            </div>
                            <div class="approval-meta">${esc(ck.detail)}</div>
                          </div>`
                        )
                        .join("")}
                    </div>
                  </div>`
                : ""
            }
          </div>
        </div>

        <div class="card team-main">
          <div class="team-header">
            <div style="min-width:0;flex:1 1 240px">
              <h3 class="card-title">#${esc(fmtChName(activeCh))}</h3>
              <div class="team-meta-line">
                <span>${esc(fmtChDesc(activeCh))}</span>
                <span class="team-meta-chips">
                  <span>${isTr ? "Üye:" : "Members:"} <strong>${(activeCh.members || []).length}</strong></span>
                  <span>·</span>
                  <span>${isTr ? "Şirket:" : "Workspace:"} <strong>${esc(activeCh.company || bs.active_company)}</strong></span>
                </span>
              </div>
            </div>
            <div class="toolbar-row">
              <button id="tmRefreshBtn" class="btn btn-secondary btn-sm" type="button">${esc(tr("team_refresh", "Sync"))}</button>
              ${safeExternalUrl(activeCh.wa_group_link) ? `<a href="${esc(safeExternalUrl(activeCh.wa_group_link))}" target="_blank" rel="noopener noreferrer" class="btn btn-teal btn-sm">${esc(tr("team_open_wa_group", "Open WA Group"))}</a>` : ""}
              ${activeCh.slug && activeCh.slug !== "general" ? `<button id="tmDeleteChBtn" class="btn btn-danger btn-sm" type="button">${esc(tr("team_delete", "Delete Channel"))}</button>` : ""}
            </div>
          </div>

          <div class="team-wa-bar">
            <span class="kpi-label" style="margin-right:4px">${esc(tr("team_wa_label", "WhatsApp Group Link"))}</span>
            <input id="tmWaGroupInput" type="url" value="${esc(activeCh.wa_group_link || "")}" placeholder="${isTr ? "https://chat.whatsapp.com/GrupDavetLinkiniz" : "https://chat.whatsapp.com/YourEmployeeGroupInvite"}" style="flex:1;min-width:180px" />
            <button id="tmSaveWaBtn" class="btn btn-secondary btn-sm" type="button">${esc(tr("team_wa_save", "Save WA Link"))}</button>
          </div>

          <div id="teamMessageStream" class="team-stream" role="region" aria-live="polite">
            ${renderTeamMessagesHtml(team)}
          </div>

          <div class="team-composer">
            <div class="team-assign-grid">
              <label style="font-size:11.5px;color:var(--bx-text-2);font-weight:600">
                ${esc(tr("team_assign_op", "Assign Operator"))}
                <select id="tmAssignee">
                  <option value="">${esc(tr("team_broadcast", "General Broadcast"))}</option>
                  ${operators
                    .map((u) => `<option value="${esc(u.username)}">${esc(u.display_name || u.username)}${u.phone ? " (WA)" : ""}</option>`)
                    .join("")}
                </select>
              </label>
              <label style="font-size:11.5px;color:var(--bx-text-2);font-weight:600">
                ${esc(tr("team_priority", "Priority"))}
                <select id="tmPrio">
                  <option value="">${esc(tr("team_prio_auto", "Auto (from /task)"))}</option>
                  <option value="Normal">${esc(tr("prio_normal", "Normal"))}</option>
                  <option value="High">${esc(tr("prio_high", "High"))}</option>
                  <option value="Low">${esc(tr("prio_low", "Low"))}</option>
                </select>
              </label>
              <label style="font-size:11.5px;color:var(--bx-text-2);font-weight:600">
                ${esc(tr("team_due", "Due Date"))}
                <input id="tmDue" type="date" />
              </label>
              <label style="font-size:11.5px;color:var(--bx-text-2);font-weight:600">
                ${esc(tr("team_linked_lead", "Linked CRM Lead"))}
                <select id="tmLead">
                  <option value="">${esc(tr("team_none", "None"))}</option>
                  ${leads.slice(0, 60).map((l) => `<option value="${esc(l.business_name)}">${esc(l.business_name)}</option>`).join("")}
                </select>
              </label>
            </div>
            <div class="toolbar-row">
              <input id="tmBodyInput" type="text" placeholder="${esc(tr("team_msg_placeholder", "Type update or '/task @user Confirm spec #high'..."))}" style="flex:1 1 220px" />
              <button id="tmSendBtn" class="btn btn-primary" type="button">${esc(tr("team_send_btn", "Send Message"))}</button>
              <button id="tmAssignBtn" class="btn btn-teal" type="button">${esc(tr("team_assign_btn", "Assign Task & WA"))}</button>
            </div>
          </div>
        </div>
      </div>
    `;

    root.querySelectorAll(".team-ch-btn").forEach((btn) => {
      btn.onclick = async () => {
        try {
          state.teamChannel = btn.dataset.ch;
          state.bootstrap.team = await apiGet(`/api/team/state?channel=${encodeURIComponent(state.teamChannel)}`);
          renderTeam(root);
        } catch (err) {
          showToast(err.message, true);
        }
      };
    });

    $("tmAutoGroupBtn").onclick = async () => {
      try {
        const res = await apiPost("/api/team/auto-group", { channel: activeSlug });
        state.bootstrap.team = res.team;
        showToast(`Auto-grouped ${res.sync.synced_count} channels.`, "success");
        renderTeam(root);
      } catch (err) {
        showToast(err.message, true);
      }
    };

    $("tmAddChBtn").onclick = async () => {
      const name = $("tmNewChName").value.trim();
      if (!name) return showToast("Enter a channel name.", true);
      try {
        const res = await apiPost("/api/team/channels", {
          name,
          kind: "custom",
          wa_group_link: $("tmNewChWa").value.trim(),
        });
        state.teamChannel = res.channel.slug;
        state.bootstrap.team = res.team;
        showToast(`Created #${res.channel.name}.`, "success");
        renderTeam(root);
      } catch (err) {
        showToast(err.message, true);
      }
    };

    $("tmSaveWaBtn").onclick = async () => {
      try {
        const res = await apiPost("/api/team/channels", {
          slug: activeSlug,
          wa_group_link: $("tmWaGroupInput").value.trim(),
        });
        state.bootstrap.team = res.team;
        showToast("WhatsApp group link saved for #" + activeCh.name, "success");
        renderTeam(root);
      } catch (err) {
        showToast(err.message, true);
      }
    };

    $("tmHealthBtn").onclick = async () => {
      try {
        const res = await apiPost("/api/team/health-check", { channel_slug: activeSlug });
        state.lastTeamHealth = res.report;
        state.bootstrap.team = res.team;
        showToast(res.ok ? "Channel & dispatch diagnostics passed." : "Channel check reported issues.", res.ok ? "success" : true);
        renderTeam(root);
      } catch (err) {
        showToast(err.message, true);
      }
    };

    $("tmRefreshBtn").onclick = async () => {
      try {
        state.bootstrap.team = await apiGet(`/api/team/state?channel=${encodeURIComponent(activeSlug)}`);
        renderTeam(root);
      } catch (err) {
        showToast(err.message, true);
      }
    };

    if ($("tmDeleteChBtn")) {
      $("tmDeleteChBtn").onclick = async () => {
        try {
          const res = await apiPost("/api/team/channels/delete", { slug: activeSlug });
          state.teamChannel = "general";
          state.bootstrap.team = res.team;
          showToast(`Removed #${activeCh.name}.`, "success");
          renderTeam(root);
        } catch (err) {
          showToast(err.message, true);
        }
      };
    }

    async function submitTeamPost(assignMode) {
      const txt = $("tmBodyInput").value.trim();
      if (!txt) return showToast("Write a message or task instruction first.", true);
      try {
        const payload = {
          channel_slug: activeSlug,
          body: txt,
          assignee: $("tmAssignee").value,
          due_date: $("tmDue").value,
          lead_name: $("tmLead").value,
          create_task: assignMode,
          include_whatsapp: assignMode || Boolean(activeCh.wa_group_link),
        };
        if ($("tmPrio").value) payload.priority = $("tmPrio").value;
        const res = await apiPost("/api/team/send", payload);
        state.bootstrap.team = res.team;
        state.bootstrap.tasks = res.tasks;
        state.bootstrap.open_task_count = res.open_count;
        updateChrome();
        renderTeam(root);
        showToast(
          res.task_id
            ? `Task #${res.task_id} assigned & WhatsApp dispatch ready.`
            : "Message posted to #" + activeCh.name,
          "success"
        );
      } catch (err) {
        showToast(err.message, true);
      }
    }

    $("tmSendBtn").onclick = () => submitTeamPost(false);
    $("tmAssignBtn").onclick = () => submitTeamPost(true);
    $("tmBodyInput").onkeydown = (ev) => {
      if (ev.key === "Enter" && !ev.shiftKey) {
        ev.preventDefault();
        submitTeamPost(false);
      }
    };

    const streamEl = $("teamMessageStream");
    bindTeamMessageEvents(streamEl);
    if (streamEl) streamEl.scrollTop = streamEl.scrollHeight;
    startTeamPolling();
  }

  // ── 3C. Customizable Inventory, Websites, Trendyol & Logo ERP ─
  function renderInventory(root) {
    const isTr = currentLang() === "tr";
    const inv = (state.bootstrap && state.bootstrap.inventory) || { custom_fields: [], items: [], channels: [], movements: [], summary: {} };
    const cfields = inv.custom_fields || [];
    const items = inv.items || [];
    const channels = inv.channels || [];
    const movements = inv.movements || [];
    const summary = inv.summary || {};
    const tab = state.invTab || "stock";

    const kpiHtml = `
      <div class="inv-kpi-strip">
        <div class="kpi-card inv-kpi-card"><div class="kpi-label">${esc(tr("inv_total_skus", "Total SKUs"))}</div><div class="kpi-value">${summary.total_skus ?? items.length}</div></div>
        <div class="kpi-card inv-kpi-card"><div class="kpi-label">${esc(tr("inv_master_units", "Master Units"))}</div><div class="kpi-value">${summary.total_units ?? 0}</div></div>
        <div class="kpi-card inv-kpi-card"><div class="kpi-label">${esc(tr("inv_low_stock", "Low Stock Alerts"))}</div><div class="kpi-value">${summary.low_stock_skus ?? 0}</div></div>
        <div class="kpi-card inv-kpi-card"><div class="kpi-label">${esc(tr("inv_sales_channels", "Sales Channels"))}</div><div class="kpi-value">${summary.active_channels ?? channels.length}</div></div>
        <div class="kpi-card inv-kpi-card"><div class="kpi-label">${esc(tr("inv_pending_sync", "Pending Channel Sync"))}</div><div class="kpi-value">${summary.pending_syncs ?? 0}</div></div>
      </div>
      <div class="crm-toolbar inv-toolbar">
        <div class="segmented">
          <button type="button" class="inv-tab-btn ${tab === "stock" ? "active" : ""}" data-itab="stock">${esc(tr("sub_inv_stock", "Stock & Custom Fields"))}</button>
          <button type="button" class="inv-tab-btn ${tab === "channels" ? "active" : ""}" data-itab="channels">${esc(tr("sub_inv_channels", "Websites & Marketplaces"))}</button>
          <button type="button" class="inv-tab-btn ${tab === "logo" ? "active" : ""}" data-itab="logo">${esc(tr("sub_inv_logo", "Logo ERP Bridge"))}</button>
          <button type="button" class="inv-tab-btn ${tab === "ledger" ? "active" : ""}" data-itab="ledger">${esc(tr("sub_inv_ledger", "Movement Ledger"))} (${movements.length})</button>
        </div>
        <div class="inv-export-pills">
          <a href="/api/export/inventory.xlsx" class="btn btn-secondary btn-sm" data-tip="${isTr ? "Stok ve kanal dağılımını Excel (.xlsx) olarak dışa aktarır." : "Export inventory and channel allocations to Excel (.xlsx)."}">${esc(tr("inv_export_xlsx", "XLSX"))}</a>
          <a href="/api/export/inventory.csv" class="btn btn-secondary btn-sm" data-tip="${isTr ? "Stok kartlarını CSV olarak indirir." : "Export inventory SKUs as CSV."}">${esc(tr("inv_export_csv", "CSV"))}</a>
          <a href="/api/export/stock-movements.csv" class="btn btn-secondary btn-sm" data-tip="${isTr ? "Değiştirilemez stok hareket defterini CSV olarak indirir." : "Export immutable stock movement ledger as CSV."}">${esc(tr("inv_export_ledger", "Defter"))}</a>
          <a href="/api/export/logo-items.xml" class="btn btn-secondary btn-sm" data-tip="${isTr ? "Logo Tiger/GO uyumlu ITEMS XML çıktısı indirir." : "Download Logo Tiger/GO compatible ITEMS XML."}">${esc(tr("inv_export_logo", "Logo XML"))}</a>
        </div>
      </div>
    `;

    let bodyHtml = "";
    if (tab === "stock") {
      bodyHtml = `
        <div class="card inv-card-compact" style="margin-bottom:12px">
          <div class="card-head inv-head-compact">
            <h3 class="card-title">${isTr ? "Kanal Bağlantılı Stok Hareketi" : "Channel-Linked Stock Movement"}</h3>
            <span class="approval-meta">${isTr ? "Web, Pazaryeri ve CRM tahsisleri otomatik eşitlenir" : "Website, Marketplace & CRM allocations sync automatically"}</span>
          </div>
          <div class="inv-move-bar">
            <label>SKU *
              <select id="mvSku">
                ${items.map((it) => `<option value="${esc(it.sku)}">${esc(it.sku)} — ${esc(it.name)} (${it.quantity})</option>`).join("") || `<option value="">${isTr ? "Önce bir SKU ekleyin" : "Add an SKU first"}</option>`}
              </select>
            </label>
            <label>${isTr ? "Kanal" : "Channel"}
              <select id="mvChannel">
                <option value="direct">${isTr ? "Doğrudan / CRM" : "Direct / CRM"}</option>
                ${channels.map((c) => `<option value="${esc(c.slug)}">${esc(c.name)}</option>`).join("")}
              </select>
            </label>
            <label>${isTr ? "Tür" : "Type"}
              <select id="mvType">
                <option value="SALE">${isTr ? "Satış / Düş" : "Sale / Deduct"}</option>
                <option value="WEBSITE_ORDER">${isTr ? "Web Siparişi" : "Web Order"}</option>
                <option value="TRENDYOL_ORDER">${isTr ? "Pazaryeri" : "Marketplace"}</option>
                <option value="RESTOCK">${isTr ? "Stok Girişi" : "Restock"}</option>
                <option value="RETURN">${isTr ? "İade" : "Return"}</option>
              </select>
            </label>
            <label>${isTr ? "Adet" : "Qty"}
              <input id="mvQty" type="number" min="1" value="1" />
            </label>
            <label>${isTr ? "Sipariş No" : "Ref"}
              <input id="mvRef" type="text" placeholder="ORD-1024" />
            </label>
            <button id="mvApplyBtn" class="btn btn-primary btn-sm inv-move-submit" type="button" ${items.length ? "" : "disabled"} data-tip="${isTr ? "Stok hareketini kaydeder ve tüm bağlı kanalları eşitler." : "Record stock movement and recalculate channel allocations."}">${isTr ? "Uygula" : "Apply"}</button>
          </div>
        </div>

        <div class="inv-split-grid" style="margin-bottom:12px">
          <div class="card inv-card-compact">
            <div class="card-head inv-head-compact"><h3 class="card-title">${isTr ? "SKU Ekle / Güncelle" : "Add / Update SKU"}</h3></div>
            <div class="inv-form-grid">
              <label>${isTr ? "SKU Kodu *" : "SKU Code *"}<input id="invSku" type="text" placeholder="${isTr ? "FX-PANEL-01" : "FX-PANEL-01"}" /></label>
              <label>${isTr ? "Barkod / EAN" : "Barcode / EAN"}<input id="invBarcode" type="text" placeholder="8690001000012" /></label>
              <label class="inv-col-span2">${isTr ? "Ürün / Hizmet Adı *" : "Product Name *"}<input id="invName" type="text" placeholder="${isTr ? "Akustik Alüminyum Panel 120cm" : "Acoustic Aluminum Panel 120cm"}" /></label>
              <label>${isTr ? "Kategori / Grup" : "Category"}<input id="invCat" type="text" value="${isTr ? "Genel" : "General"}" /></label>
              <label>${isTr ? "Depo" : "Warehouse"}<input id="invWh" type="text" value="${isTr ? "Ana Depo" : "Main Warehouse"}" /></label>
              <label>${isTr ? "Ana Stok" : "Master Qty"}<input id="invQty" type="number" min="0" value="25" /></label>
              <label>${isTr ? "Satış Fiyatı" : "Sale Price"}<input id="invPrice" type="number" min="0" step="0.01" value="149.00" /></label>
              <label>${isTr ? "Kritik Eşik" : "Min Alert"}<input id="invMin" type="number" min="0" value="5" /></label>
              ${cfields
                .map(
                  (f) => `<label>${esc(f.label)}<input class="inv-custom-inp" data-ckey="${esc(f.key)}" type="${f.type === "number" ? "number" : "text"}" placeholder="${isTr ? "Özel değer" : "Custom value"}" /></label>`
                )
                .join("")}
            </div>
            <div class="inv-card-foot">
              <button id="invSaveBtn" class="btn btn-primary btn-sm" type="button">${isTr ? "Ürünü Kaydet & Eşitle" : "Save & Sync"}</button>
            </div>
          </div>

          <div class="card inv-card-compact">
            <div class="card-head inv-head-compact">
              <h3 class="card-title">${isTr ? "Özel Ürün Alanları" : "Custom Attributes"}</h3>
              <button id="cfSaveBtn" class="btn btn-secondary btn-sm" type="button">${isTr ? "Şemayı Kaydet" : "Save Schema"}</button>
            </div>
            <p class="approval-meta" style="margin:0 0 8px">${isTr ? "Ölçü, malzeme, renk veya seri kodu gibi ek sütunlar tanımlayın." : "Define custom specs like size, finish, or serial code."}</p>
            <div id="cfRows" class="inv-cf-list">
              ${cfields
                .map(
                  (f, idx) => `<div class="inv-cf-row">
                    <input class="cf-label" data-idx="${idx}" type="text" value="${esc(f.label)}" placeholder="${isTr ? "Özellik Adı" : "Attribute Label"}" />
                    <select class="cf-type" data-idx="${idx}">
                      <option value="text" ${f.type === "text" ? "selected" : ""}>${isTr ? "Metin" : "Text"}</option>
                      <option value="number" ${f.type === "number" ? "selected" : ""}>${isTr ? "Sayı" : "Number"}</option>
                    </select>
                    <button type="button" class="btn btn-danger btn-sm cf-del-btn" data-idx="${idx}">${isTr ? "Sil" : "Del"}</button>
                  </div>`
                )
                .join("")}
            </div>
            <div class="inv-cf-add">
              <input id="cfNewLabel" type="text" placeholder="${isTr ? "Yeni özellik (ör. Renk)" : "New field (e.g. Color)"}" />
              <select id="cfNewType"><option value="text">${isTr ? "Metin" : "Text"}</option><option value="number">${isTr ? "Sayı" : "Number"}</option></select>
              <button id="cfAddBtn" class="btn btn-secondary btn-sm" type="button">${isTr ? "+ Ekle" : "+ Add"}</button>
            </div>
          </div>
        </div>

        <div class="card">
          <div class="card-head"><h3 class="card-title">${isTr ? "Canlı Stok & Kanal Dağılımı" : "Live Inventory & Channel Stock Allocation"}</h3></div>
          <div class="table-wrap">
            <table class="bx-table">
              <thead>
                <tr>
                  <th>${isTr ? "SKU / Barkod" : "SKU / Barcode"}</th>
                  <th>${isTr ? "Ürün Adı" : "Product Name"}</th>
                  <th>${isTr ? "Depo" : "Warehouse"}</th>
                  <th>${isTr ? "Ana Stok" : "Master Qty"}</th>
                  <th>${isTr ? "Bağlı Kanal Stokları" : "Linked Channels Stock"}</th>
                  ${cfields.map((f) => `<th>${esc(f.label)}</th>`).join("")}
                  <th>${isTr ? "Durum" : "Status"}</th>
                  <th>${isTr ? "İşlem" : "Action"}</th>
                </tr>
              </thead>
              <tbody>
                ${items
                  .map(
                    (it) => `<tr>
                      <td><div class="inv-mono">${esc(it.sku)}</div><div class="approval-meta">${esc(it.barcode || "-")}</div></td>
                      <td><strong>${esc(it.name)}</strong><div class="approval-meta">${esc(it.category)} | ${isTr ? "Fiyat" : "Sale"}: ${Number(it.sale_price || 0).toFixed(2)}</div></td>
                      <td>${esc(it.warehouse)}</td>
                      <td><strong>${it.quantity} ${esc(it.unit)}</strong></td>
                      <td>${
                        (it.channel_links || [])
                          .map((l) => `<span class="inv-channel-pill">${esc(l.channel_name || l.channel_slug)}: <span class="badge ${l.sync_status === "synced" ? "badge-ok" : "badge-info"}">${l.channel_qty}</span></span>`)
                          .join("") || `<span class="badge badge-muted">${isTr ? "Henüz kanal bağlı değil" : "No channels linked yet"}</span>`
                      }</td>
                      ${cfields.map((f) => `<td>${esc((it.attributes || {})[f.key] ?? "-")}</td>`).join("")}
                      <td><span class="badge ${it.low_stock ? "badge-danger" : "badge-ok"}">${it.low_stock ? (isTr ? "Düşük Stok" : "Low Stock") : (isTr ? "Stokta" : "In Stock")}</span></td>
                      <td><button type="button" class="btn btn-danger btn-sm inv-del-btn" data-sku="${esc(it.sku)}">${isTr ? "Sil" : "Del"}</button></td>
                    </tr>`
                  )
                  .join("") || `<tr><td colspan="${7 + cfields.length}">${isTr ? "Stok takibine başlamak için yukarıdan bir SKU ekleyin veya Logo ERP ürünlerini içe aktarın." : "Add an SKU above or import Logo ERP items to start tracking stock across channels."}</td></tr>`}
              </tbody>
            </table>
          </div>
        </div>
      `;
    } else if (tab === "channels") {
      const originBase = window.location.origin;
      bodyHtml = `
        <div class="grid-2" style="margin-bottom:14px">
          <div class="card">
            <div class="card-head"><h3 class="card-title">${isTr ? "Web Sitesi, Admin Paneli veya Pazaryeri Bağla" : "Connect Website, Admin Panel or Marketplace"}</h3></div>
            <div class="form-grid">
              <label>${isTr ? "Kanal Adı *" : "Channel Name *"}<input id="chName" type="text" placeholder="${isTr ? "ör. Kurumsal E-Ticaret veya Trendyol Mağaza" : "e.g. Company Storefront or Trendyol TR"}" /></label>
              <label>${isTr ? "Bağlayıcı Türü" : "Connector Type"}
                <select id="chType">
                  <option value="website">${isTr ? "Web Sitesi / Webhook" : "Website / Webhook"}</option>
                  <option value="woocommerce">WooCommerce Store REST</option>
                  <option value="trendyol">Trendyol Seller API</option>
                  <option value="hepsiburada">Hepsiburada Merchant API</option>
                  <option value="n11">n11 Seller API</option>
                  <option value="shopier">Shopier REST / Webhook</option>
                  <option value="logo_erp">Logo Objects REST API</option>
                  <option value="custom_api">${isTr ? "Özel Admin Panel API" : "Custom Admin Store API"}</option>
                </select>
              </label>
              <label>${isTr ? "Web Sitesi veya API Adresi" : "Website or API Base URL"}<input id="chUrl" type="url" placeholder="https://magazam.com / https://apigw.trendyol.com" /></label>
              <label>${isTr ? "Satıcı ID / Firma No" : "Seller ID / Firm No"}<input id="chSeller" type="text" placeholder="123456" /></label>
              <label>${isTr ? "Stok Eşitleme Kuralı" : "Stock Sync Rule"}
                <select id="chMode">
                  <option value="shared">${isTr ? "Ortak Havuz (Eşit Anlık Stok)" : "Shared Pool (Real-Time Equal Stock)"}</option>
                  <option value="buffer">${isTr ? "Ortak Havuz Eksi Güvenlik Payı" : "Shared Minus Safety Buffer"}</option>
                  <option value="dedicated">${isTr ? "Kanala Özel Sabit Tahsis" : "Dedicated Channel Allocation"}</option>
                </select>
              </label>
              <label>${isTr ? "Güvenlik Payı (Yedekte Tutulan)" : "Safety Buffer (Units Kept Offline)"}<input id="chBuffer" type="number" min="0" value="0" /></label>
              <label>${isTr ? "API Anahtarı (Yerel Kasada)" : "API Key / Token (Local Vault)"}<input id="chApiKey" type="password" placeholder="${isTr ? "İsteğe bağlı API anahtarı" : "Optional API Key"}" /></label>
              <label>${isTr ? "API Gizli Anahtar (Secret)" : "API Secret (Local Vault)"}<input id="chApiSecret" type="password" placeholder="${isTr ? "İsteğe bağlı API Secret" : "Optional API Secret"}" /></label>
            </div>
            <div class="inv-card-foot">
              <button id="chAddBtn" class="btn btn-primary btn-sm" type="button">${isTr ? "Kanalı Kaydet & Bağla" : "Save & Link Channel"}</button>
            </div>
          </div>

          <div class="card">
            <div class="card-head"><h3 class="card-title">${isTr ? "Gelen Web Sitesi Sipariş Webhook'u" : "Inbound Website Order Webhook"}</h3></div>
            <p class="status-note">${isTr ? "Web sitenizden (WordPress, Next.js, Shopier veya özel admin panelinizden) gelen siparişleri doğrudan Findix365'e ileterek tüm bağlı pazaryerlerinden atomik stok düşümü sağlayın." : "Send real checkout orders from your website admin panel (WordPress, Next.js, Shopier, custom store) directly into Findix365 to deduct stock across every linked marketplace atomically."}</p>
            <div class="inv-webhook-box" style="margin-top:10px">
              <div><strong>Endpoint:</strong> <span class="inv-mono">POST ${esc(originBase)}/api/webhooks/channel-order</span></div>
              <div style="margin-top:4px"><strong>Header:</strong> <span class="inv-mono">X-Findix-Token: &lt;channel webhook token&gt;</span></div>
              <div style="margin-top:4px"><strong>JSON Body:</strong> <span class="inv-mono">{"order_ref":"WEB-101","items":[{"sku":"FX-01","qty":2}]}</span></div>
            </div>
            ${
              state.lastTrendyolDryRun
                ? `<div class="manual-preview-box" style="margin-top:10px">
                    <div class="badge badge-info">${isTr ? "Son Pazaryeri Dry-Run Paketi" : "Last Marketplace Dry-Run Payload"} (${state.lastTrendyolDryRun.count || 0})</div>
                    <pre style="margin:0;font-size:11.5px;overflow:auto;max-height:130px">${esc(JSON.stringify(state.lastTrendyolDryRun, null, 2))}</pre>
                  </div>`
                : ""
            }
          </div>
        </div>

        <div class="card">
          <div class="card-head"><h3 class="card-title">${isTr ? "Bağlı Satış Kanalları" : "Connected Channels"} (${channels.length})</h3></div>
          <div class="table-wrap">
            <table class="bx-table">
              <thead>
                <tr>
                  <th>${isTr ? "Kanal" : "Channel"}</th>
                  <th>${isTr ? "Adres / Satıcı No" : "Endpoint / Seller"}</th>
                  <th>${isTr ? "Eşitleme Kuralı" : "Sync Mode"}</th>
                  <th>Webhook Token</th>
                  <th>${isTr ? "Anahtar & Son Kontrol" : "Credentials & Last Check"}</th>
                  <th>${isTr ? "İşlemler" : "Actions"}</th>
                </tr>
              </thead>
              <tbody>
                ${channels
                  .map(
                    (c) => `<tr>
                      <td><strong>${esc(c.name)}</strong><div class="approval-meta">${esc(c.channel_type)} | SKU: ${c.linked_skus || 0}</div></td>
                      <td><div>${esc(c.base_url || "Webhook / Local")}</div><div class="approval-meta">${c.seller_id ? "ID: " + esc(c.seller_id) : ""}</div></td>
                      <td><span class="badge badge-info">${esc(c.sync_mode)}${c.sync_mode === "buffer" ? " (-" + (c.safety_buffer || 0) + ")" : ""}</span></td>
                      <td><span class="inv-mono">${esc(c.webhook_token || "••••")}</span></td>
                      <td><div>${esc(c.credential_hint || (isTr ? "Ayarlanmadı" : "Not set"))}</div><div class="approval-meta">${esc(c.last_status || c.last_sync_at || (isTr ? "Hazır" : "Idle"))}</div></td>
                      <td>
                        <div class="toolbar-row">
                          <button type="button" class="btn btn-secondary btn-sm ch-test-btn" data-slug="${esc(c.slug)}">${isTr ? "Test" : "Test"}</button>
                          ${["trendyol", "hepsiburada", "n11", "shopier"].includes(c.channel_type) ? `<button type="button" class="btn btn-secondary btn-sm ch-dry-btn" data-slug="${esc(c.slug)}">${isTr ? "Önizle" : "Dry-Run"}</button>` : ""}
                          <button type="button" class="btn btn-teal btn-sm ch-sync-btn" data-slug="${esc(c.slug)}">${isTr ? "Şimdi Eşitle" : "Sync Now"}</button>
                          <button type="button" class="btn btn-danger btn-sm ch-del-btn" data-slug="${esc(c.slug)}">${isTr ? "Sil" : "Del"}</button>
                        </div>
                      </td>
                    </tr>`
                  )
                  .join("") || `<tr><td colspan="6">${isTr ? "Henüz bağlı web sitesi veya pazaryeri kanalı yok." : "No website or marketplace channels connected yet."}</td></tr>`}
              </tbody>
            </table>
          </div>
        </div>
      `;
    } else if (tab === "logo") {
      bodyHtml = `
        <div class="grid-2">
          <div class="card">
            <div class="card-head">
              <h3 class="card-title">${isTr ? "Logo Yazılım ERP Köprüsü (Tiger 3 / GO 3)" : "Logo Yazilim ERP Bridge (Tiger 3 / GO 3)"}</h3>
              <span class="badge badge-ok">LG_XXX_ITEMS</span>
            </div>
            <p class="status-note">${isTr ? "Logo Objects REST (<code>/api/v1.0/items</code>) ve Logo XML/CSV malzeme kartlarını doğrudan Findix365 stoğuna ve bağlı pazaryerlerine eşler." : "Maps Logo Objects REST (<code>/api/v1.0/items</code>) and Logo XML/CSV exports directly into Findix365 inventory and linked marketplaces."}</p>
            <div class="kv-list" style="margin:12px 0">
              <div class="kv-key">Logo <code>code</code></div><div class="kv-val">SKU &amp; <code>logo_code</code></div>
              <div class="kv-key">Logo <code>name</code></div><div class="kv-val">${isTr ? "Malzeme / Ürün Adı" : "Product Title"}</div>
              <div class="kv-key">Logo <code>producerCode</code></div><div class="kv-val">${isTr ? "Barkod (Pazaryerleri ile Ortak)" : "Barcode (Shared with Marketplaces)"}</div>
              <div class="kv-key">Logo <code>stGrpCode / specCode</code></div><div class="kv-val">${isTr ? "Kategori & Özel Kod" : "Category & Custom Spec"}</div>
              <div class="kv-key">Logo <code>onHand / warehouse</code></div><div class="kv-val">${isTr ? "Ana Stok Adedi & Depo" : "Master Quantity & Warehouse"}</div>
            </div>
            <a href="/api/export/logo-items.xml" class="btn btn-secondary btn-sm">${isTr ? "Logo ITEMS XML İndir" : "Download Logo ITEMS XML Export"}</a>
          </div>

          <div class="card">
            <div class="card-head"><h3 class="card-title">${isTr ? "Logo XML / JSON / CSV Ürün İçe Aktar" : "Import Logo XML / JSON / CSV Items"}</h3></div>
            <label class="full-label">
              ${isTr ? "Logo XML (<code>&lt;ITEMS&gt;&lt;ITEM&gt;...&lt;/ITEM&gt;&lt;/ITEMS&gt;</code>), REST JSON veya CSV satırlarını yapıştırın" : "Paste Logo XML (<code>&lt;ITEMS&gt;&lt;ITEM&gt;...&lt;/ITEM&gt;&lt;/ITEMS&gt;</code>), REST JSON, or CSV rows"}
              <textarea id="logoRawTxt" rows="9" placeholder="CODE;NAME;PRODUCERCODE;STGRPCODE;SPECODE;ONHAND;SALEPRICE&#10;LG-101;Acoustic Oak Panel;8690001001015;PANELS;OAK-120;40;189.00"></textarea>
            </label>
            <div class="toolbar-row" style="margin-top:10px">
              <input id="logoWh" type="text" value="${isTr ? "Logo Ana Depo" : "Logo Main Warehouse"}" placeholder="${isTr ? "Hedef Depo" : "Target Warehouse"}" style="width:180px" />
              <button id="logoImpBtn" class="btn btn-primary" type="button">${isTr ? "Eşleştir & Stoğa Aktar" : "Map & Import Into Inventory"}</button>
            </div>
          </div>
        </div>
      `;
    } else {
      bodyHtml = `
        <div class="card">
          <div class="card-head"><h3 class="card-title">${isTr ? "Değiştirilemez Stok Hareket Denetim Defteri" : "Immutable Stock Movement Audit Ledger"}</h3></div>
          <div class="table-wrap">
            <table class="bx-table">
              <thead>
                <tr><th>${isTr ? "Tarih" : "Timestamp"}</th><th>SKU</th><th>${isTr ? "Kanal" : "Channel"}</th><th>${isTr ? "Tür" : "Type"}</th><th>${isTr ? "Fark" : "Delta"}</th><th>${isTr ? "Önce → Sonra" : "Before -> After"}</th><th>${isTr ? "Sipariş No" : "Order Ref"}</th><th>${isTr ? "Kullanıcı" : "Operator"}</th><th>${isTr ? "Not" : "Note"}</th></tr>
              </thead>
              <tbody>
                ${movements
                  .map(
                    (m) => `<tr>
                      <td>${esc(m.created_at)}</td>
                      <td><span class="inv-mono">${esc(m.sku)}</span></td>
                      <td>${esc(m.channel_slug || "-")}</td>
                      <td><span class="badge badge-info">${esc(m.movement_type)}</span></td>
                      <td><span class="badge ${m.delta_qty < 0 ? "badge-danger" : "badge-ok"}">${m.delta_qty > 0 ? "+" + m.delta_qty : m.delta_qty}</span></td>
                      <td>${m.balance_before} -&gt; <strong>${m.balance_after}</strong></td>
                      <td>${esc(m.order_ref || "-")}</td>
                      <td>${esc(m.operator || "-")}</td>
                      <td>${esc(m.note || "")}</td>
                    </tr>`
                  )
                  .join("") || `<tr><td colspan="9">${isTr ? "Henüz kaydedilmiş stok hareketi yok." : "No stock movements recorded yet."}</td></tr>`}
              </tbody>
            </table>
          </div>
        </div>
      `;
    }

    root.innerHTML = kpiHtml + bodyHtml;

    root.querySelectorAll(".inv-tab-btn").forEach((b) => {
      b.onclick = () => setInvTab(b.dataset.itab);
    });

    if (tab === "stock") {
      $("invSaveBtn").onclick = async () => {
        const attrs = {};
        root.querySelectorAll(".inv-custom-inp").forEach((inp) => {
          if (inp.value.trim() !== "") attrs[inp.dataset.ckey] = inp.value.trim();
        });
        try {
          const res = await apiPost("/api/inventory/items", {
            sku: $("invSku").value,
            barcode: $("invBarcode").value,
            name: $("invName").value,
            category: $("invCat").value,
            warehouse: $("invWh").value,
            quantity: Number($("invQty").value || 0),
            sale_price: Number($("invPrice").value || 0),
            min_stock: Number($("invMin").value || 5),
            attributes: attrs,
          });
          state.bootstrap.inventory = res.inventory;
          showToast(`Saved SKU ${res.item.sku} and synchronized channels.`, "success");
          renderInventory(root);
        } catch (err) {
          showToast(err.message, true);
        }
      };

      $("mvApplyBtn").onclick = async () => {
        try {
          const res = await apiPost("/api/inventory/order", {
            sku: $("mvSku").value,
            channel_slug: $("mvChannel").value,
            movement_type: $("mvType").value,
            qty: Number($("mvQty").value || 1),
            order_ref: $("mvRef").value,
          });
          state.bootstrap.inventory = res.inventory;
          showToast(res.message, "success");
          renderInventory(root);
        } catch (err) {
          showToast(err.message, true);
        }
      };

      root.querySelectorAll(".inv-del-btn").forEach((btn) => {
        btn.onclick = async () => {
          const res = await apiPost("/api/inventory/items/delete", { sku: btn.dataset.sku });
          state.bootstrap.inventory = res.inventory;
          showToast(`Deleted SKU ${btn.dataset.sku}.`);
          renderInventory(root);
        };
      });

      const collectFields = () => {
        const next = [];
        root.querySelectorAll(".cf-label").forEach((el) => {
          const idx = el.dataset.idx;
          const lbl = el.value.trim();
          const tpEl = root.querySelector(`.cf-type[data-idx="${idx}"]`);
          if (lbl) next.push({ label: lbl, type: tpEl ? tpEl.value : "text" });
        });
        return next;
      };

      $("cfAddBtn").onclick = async () => {
        const lbl = $("cfNewLabel").value.trim();
        if (!lbl) return showToast("Enter an attribute name.", true);
        const fields = collectFields();
        fields.push({ label: lbl, type: $("cfNewType").value });
        const res = await apiPost("/api/inventory/custom-fields", { fields });
        state.bootstrap.inventory = res.inventory;
        showToast("Custom stock attribute added.", "success");
        renderInventory(root);
      };

      $("cfSaveBtn").onclick = async () => {
        const res = await apiPost("/api/inventory/custom-fields", { fields: collectFields() });
        state.bootstrap.inventory = res.inventory;
        showToast("Custom stock schema updated.", "success");
        renderInventory(root);
      };

      root.querySelectorAll(".cf-del-btn").forEach((btn) => {
        btn.onclick = async () => {
          const rmIdx = String(btn.dataset.idx);
          const fields = [];
          root.querySelectorAll(".cf-label").forEach((el) => {
            if (String(el.dataset.idx) !== rmIdx && el.value.trim()) {
              const tpEl = root.querySelector(`.cf-type[data-idx="${el.dataset.idx}"]`);
              fields.push({ label: el.value.trim(), type: tpEl ? tpEl.value : "text" });
            }
          });
          const res = await apiPost("/api/inventory/custom-fields", { fields });
          state.bootstrap.inventory = res.inventory;
          renderInventory(root);
        };
      });
    } else if (tab === "channels") {
      $("chAddBtn").onclick = async () => {
        try {
          const res = await apiPost("/api/inventory/channels", {
            name: $("chName").value,
            channel_type: $("chType").value,
            base_url: $("chUrl").value,
            seller_id: $("chSeller").value,
            sync_mode: $("chMode").value,
            safety_buffer: Number($("chBuffer").value || 0),
            api_key: $("chApiKey").value,
            api_secret: $("chApiSecret").value,
          });
          state.bootstrap.inventory = res.inventory;
          showToast(`Connected channel: ${res.channel.name}.`, "success");
          renderInventory(root);
        } catch (err) {
          showToast(err.message, true);
        }
      };

      root.querySelectorAll(".ch-copy-tok").forEach((btn) => {
        btn.onclick = async () => {
          try {
            await navigator.clipboard.writeText(btn.dataset.tok || "");
            showToast("Webhook token copied.", "success");
          } catch (_) {
            showToast("Token: " + (btn.dataset.tok || ""));
          }
        };
      });

      root.querySelectorAll(".ch-test-btn").forEach((btn) => {
        btn.onclick = async () => {
          try {
            const res = await apiPost("/api/inventory/channels/test", { slug: btn.dataset.slug });
            state.bootstrap.inventory = res.inventory;
            showToast(res.message, "success");
            renderInventory(root);
          } catch (err) {
            showToast(err.message, true);
          }
        };
      });

      root.querySelectorAll(".ch-dry-btn").forEach((btn) => {
        btn.onclick = async () => {
          try {
            const res = await apiPost("/api/inventory/sync-channel", { slug: btn.dataset.slug, dry_run: true });
            state.lastTrendyolDryRun = res.details;
            showToast(res.message, "success");
            renderInventory(root);
          } catch (err) {
            showToast(err.message, true);
          }
        };
      });

      root.querySelectorAll(".ch-sync-btn").forEach((btn) => {
        btn.onclick = async () => {
          try {
            const res = await apiPost("/api/inventory/sync-channel", { slug: btn.dataset.slug });
            state.bootstrap.inventory = res.inventory;
            showToast(res.message, "success");
            renderInventory(root);
          } catch (err) {
            showToast(err.message, true);
          }
        };
      });

      root.querySelectorAll(".ch-del-btn").forEach((btn) => {
        btn.onclick = async () => {
          const res = await apiPost("/api/inventory/channels/delete", { slug: btn.dataset.slug });
          state.bootstrap.inventory = res.inventory;
          renderInventory(root);
        };
      });
    } else if (tab === "logo") {
      $("logoImpBtn").onclick = async () => {
        try {
          const res = await apiPost("/api/inventory/logo-import", {
            raw_text: $("logoRawTxt").value,
            warehouse: $("logoWh").value,
          });
          state.bootstrap.inventory = res.inventory;
          showToast(`Imported ${res.imported} Logo ERP item(s) and updated channel links.`, "success");
          setInvTab("stock");
        } catch (err) {
          showToast(err.message, true);
        }
      };
    }
  }

  // ── 4. Tasks ────────────────────────────────────────────────
  function renderTasks(root) {
    const isTr = currentLang() === "tr";
    const tasks = state.bootstrap.tasks || [];
    const stLbl = (s) => (isTr ? ({ Pending: "Bekliyor", "In Progress": "Devam Ediyor", Completed: "Tamamlandı" }[s] || s) : s);
    const prLbl = (p) => (isTr ? ({ Normal: "Normal", High: "Yüksek", Low: "Düşük" }[p] || p) : p);
    root.innerHTML = `
      <div class="grid-split">
        <div class="card">
          <div class="card-head"><h3 class="card-title">${isTr ? "Takip Görevi Oluştur" : "Create Follow-Up Task"}</h3></div>
          <div class="form-grid">
            <label>${isTr ? "Görev Başlığı *" : "Task Title *"}<input id="tkTitle" type="text" placeholder="${isTr ? "Teklif sunumunu gönder" : "Send commercial proposal deck"}" /></label>
            <label>${isTr ? "Müşteri / Firma" : "Account / Company"}<input id="tkCompany" type="text" placeholder="${isTr ? "Örnek Mimarlık Ltd." : "Example Architecture LLC"}" /></label>
            <label>${isTr ? "Bitiş Tarihi" : "Due Date"}<input id="tkDue" type="date" /></label>
            <label>${isTr ? "Öncelik" : "Priority"}
              <select id="tkPrio">
                <option value="Normal">${isTr ? "Normal" : "Normal"}</option>
                <option value="High">${isTr ? "Yüksek" : "High"}</option>
                <option value="Low">${isTr ? "Düşük" : "Low"}</option>
              </select>
            </label>
          </div>
          <label class="full-label">${isTr ? "Notlar" : "Notes"}<textarea id="tkNote" rows="2" placeholder="${isTr ? "İsteğe bağlı açıklama..." : "Optional context..."}"></textarea></label>
          <button id="tkAddBtn" class="btn btn-primary" style="margin-top:10px" type="button">${isTr ? "Görev Ekle" : "Add Task"}</button>
        </div>

        <div class="card">
          <div class="card-head"><h3 class="card-title">${isTr ? "Görev Panosu" : "Task Board"} (${tasks.length})</h3></div>
          <div class="rec-list">
            ${
              tasks
                .map(
                  (t) => `<div class="approval-item">
                    <div>
                      <div class="approval-title">${esc(t.title)}</div>
                      <div class="approval-meta">${esc(t.company || (isTr ? "Genel" : "General"))} ${t.due_date ? (isTr ? "- Son: " : "- Due ") + esc(t.due_date) : ""} | ${isTr ? "Öncelik:" : "Priority:"} ${esc(prLbl(t.priority))}${t.owner_user ? " | @" + esc(t.owner_user) : ""}</div>
                    </div>
                    <div class="toolbar-row">
                      <select class="tk-status-sel" data-tid="${t.id}">
                        ${["Pending", "In Progress", "Completed"]
                          .map((st) => `<option value="${st}" ${t.status === st ? "selected" : ""}>${esc(stLbl(st))}</option>`)
                          .join("")}
                      </select>
                      <button type="button" class="btn btn-danger btn-sm tk-del-btn" data-tid="${t.id}">${isTr ? "Sil" : "Del"}</button>
                    </div>
                  </div>`
                )
                .join("") || `<div class="empty-box">${isTr ? "Henüz görev oluşturulmadı." : "No tasks created yet."}</div>`
            }
          </div>
        </div>
      </div>
    `;

    $("tkAddBtn").onclick = async () => {
      try {
        const res = await apiPost("/api/tasks", {
          title: $("tkTitle").value,
          company: $("tkCompany").value,
          due_date: $("tkDue").value,
          priority: $("tkPrio").value,
          note: $("tkNote").value,
        });
        state.bootstrap.tasks = res.tasks;
        state.bootstrap.open_task_count = res.open_count;
        showToast(isTr ? "Görev eklendi." : "Task added.", "success");
        updateChrome();
        renderTasks(root);
      } catch (e) {
        showToast(e.message, true);
      }
    };
    root.querySelectorAll(".tk-status-sel").forEach((s) => {
      s.onchange = async () => {
        try {
          const res = await apiPost("/api/tasks/status", { id: Number(s.dataset.tid), status: s.value });
          state.bootstrap.tasks = res.tasks;
          state.bootstrap.open_task_count = res.open_count;
          updateChrome();
          renderTasks(root);
        } catch (e) {
          showToast(e.message, true);
        }
      };
    });
    root.querySelectorAll(".tk-del-btn").forEach((b) => {
      b.onclick = async () => {
        const res = await apiPost("/api/tasks/delete", { id: Number(b.dataset.tid) });
        state.bootstrap.tasks = res.tasks;
        state.bootstrap.open_task_count = res.open_count;
        updateChrome();
        renderTasks(root);
      };
    });
  }

  // ── 4c. Commercial Quotes & Automated Proposal Builder ──────
  function renderQuotes(root) {
    const isTr = currentLang() === "tr";
    const bs = state.bootstrap || {};
    const leads = bs.leads || [];
    const invItems = (bs.inventory && bs.inventory.items) || [];
    const quotes = bs.quotes || [];
    if (!Array.isArray(state.quoteLines) || !state.quoteLines.length) {
      state.quoteLines = [{ sku: "", name: "", qty: 1, unit: "ADET", unit_price: 0, discount_pct: 0, vat_rate: 20 }];
    }
    const currSym = { TRY: "₺", USD: "$", EUR: "€" };
    const activeCurr = state.quoteCurr || "TRY";

    function calcTotals() {
      let sub = 0, disc = 0, vat = 0;
      state.quoteLines.forEach((ln) => {
        const g = Math.max(0, Number(ln.qty || 0)) * Math.max(0, Number(ln.unit_price || 0));
        const d = g * (Math.max(0, Math.min(100, Number(ln.discount_pct || 0))) / 100);
        const v = (g - d) * (Math.max(0, Number(ln.vat_rate || 0)) / 100);
        sub += g; disc += d; vat += v;
      });
      return { sub, disc, vat, grand: sub - disc + vat };
    }
    const t = calcTotals();
    const fmt = (n) => `${Number(n || 0).toLocaleString(isTr ? "tr-TR" : "en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currSym[activeCurr] || "₺"}`;

    root.innerHTML = `
      <div style="display:flex;flex-direction:column;gap:14px">
        <div class="card">
          <div class="card-head">
            <h3 class="card-title">${isTr ? "Yeni Ticari Teklif Oluştur" : "Create Commercial Quote"}</h3>
            <span class="badge badge-info">${esc(bs.active_company)}</span>
          </div>
          <div class="form-grid">
            <label>${isTr ? "CRM'den Müşteri Seç" : "Pick Customer from CRM"}
              <select id="qtLeadSel">
                <option value="">${isTr ? "Elle gir veya seç..." : "Enter manually or select..."}</option>
                ${leads.map((l) => `<option value="${esc(l.business_name)}">${esc(l.business_name)}</option>`).join("")}
              </select>
            </label>
            <label>${isTr ? "Para Birimi" : "Currency"}
              <select id="qtCurr">
                <option value="TRY" ${activeCurr === "TRY" ? "selected" : ""}>TRY (₺)</option>
                <option value="USD" ${activeCurr === "USD" ? "selected" : ""}>USD ($)</option>
                <option value="EUR" ${activeCurr === "EUR" ? "selected" : ""}>EUR (€)</option>
              </select>
            </label>
            <label>${isTr ? "Müşteri / Firma Adı *" : "Customer Name *"}<input id="qtCustName" type="text" placeholder="${isTr ? "Örn. Marmara Yapı A.Ş." : "Acme Corp"}" /></label>
            <label>${isTr ? "Müşteri VKN / TC" : "Customer Tax ID"}<input id="qtCustTax" type="text" placeholder="1234567890" /></label>
            <label>${isTr ? "E-posta" : "Email"}<input id="qtCustMail" type="email" /></label>
            <label>${isTr ? "Telefon" : "Phone"}<input id="qtCustPhone" type="text" /></label>
            <label>${isTr ? "Adres" : "Address"}<input id="qtCustAddr" type="text" /></label>
            <label>${isTr ? "Geçerlilik Tarihi" : "Valid Until"}<input id="qtValid" type="date" /></label>
          </div>

          <div class="toolbar-row" style="margin:10px 0 6px;justify-content:space-between">
            <strong style="font-size:12.5px">${isTr ? "Teklif Kalemleri" : "Line Items"}</strong>
            <div class="toolbar-row">
              ${invItems.length ? `<select id="qtInvPick" style="max-width:210px"><option value="">${isTr ? "Stoktan Ürün Ekle..." : "Add from Inventory..."}</option>${invItems.map((it) => `<option value="${esc(it.sku)}">${esc(it.sku)} - ${esc(it.name)} (${it.sale_price})</option>`).join("")}</select>` : ""}
              <button id="qtAddLineBtn" class="btn btn-secondary btn-sm" type="button">+ ${isTr ? "Satır Ekle" : "Add Line"}</button>
            </div>
          </div>

          <div class="table-wrap">
            <table class="bx-table">
              <thead><tr><th>${isTr ? "Kod" : "SKU"}</th><th>${isTr ? "Ürün / Hizmet" : "Item"}</th><th>${isTr ? "Miktar" : "Qty"}</th><th>${isTr ? "Birim Fiyat" : "Price"}</th><th>${isTr ? "İsk.%" : "Disc%"}</th><th>${isTr ? "KDV%" : "VAT%"}</th><th></th></tr></thead>
              <tbody id="qtLinesBody">
                ${state.quoteLines.map((ln, idx) => `<tr>
                  <td><input class="qt-in" data-i="${idx}" data-k="sku" type="text" value="${esc(ln.sku || "")}" style="width:74px" /></td>
                  <td><input class="qt-in" data-i="${idx}" data-k="name" type="text" value="${esc(ln.name || "")}" placeholder="${isTr ? "Hizmet / Ürün" : "Item name"}" style="min-width:140px" /></td>
                  <td><input class="qt-in" data-i="${idx}" data-k="qty" type="number" step="0.5" min="0.01" value="${esc(ln.qty)}" style="width:64px" /></td>
                  <td><input class="qt-in" data-i="${idx}" data-k="unit_price" type="number" step="0.01" min="0" value="${esc(ln.unit_price)}" style="width:88px" /></td>
                  <td><input class="qt-in" data-i="${idx}" data-k="discount_pct" type="number" step="1" min="0" max="100" value="${esc(ln.discount_pct)}" style="width:54px" /></td>
                  <td><input class="qt-in" data-i="${idx}" data-k="vat_rate" type="number" step="1" min="0" max="100" value="${esc(ln.vat_rate)}" style="width:54px" /></td>
                  <td><button type="button" class="btn btn-danger btn-sm qt-rm-btn" data-i="${idx}">×</button></td>
                </tr>`).join("")}
              </tbody>
            </table>
          </div>

          <div class="kv-list" style="margin-top:10px" id="qtTotalsBox">
            <div class="kv-key">${isTr ? "Ara Toplam" : "Subtotal"}</div><div class="kv-val" id="qtSub">${fmt(t.sub)}</div>
            <div class="kv-key">${isTr ? "İskonto" : "Discount"}</div><div class="kv-val" id="qtDisc">-${fmt(t.disc)}</div>
            <div class="kv-key">${isTr ? "KDV Toplamı" : "VAT"}</div><div class="kv-val" id="qtVat">${fmt(t.vat)}</div>
            <div class="kv-key"><strong>${isTr ? "GENEL TOPLAM" : "GRAND TOTAL"}</strong></div><div class="kv-val"><strong id="qtGrand">${fmt(t.grand)}</strong></div>
          </div>

          <div class="form-grid" style="margin-top:10px">
            <label>${isTr ? "Ödeme & Teslim Şartları" : "Payment Terms"}<input id="qtTerms" type="text" value="${isTr ? "%50 peşin, teslimde bakiye. Teslim süresi: 7 iş günü." : "50% advance, balance on delivery."}" /></label>
            <label>${isTr ? "Açıklama / Not" : "Notes"}<input id="qtNotes" type="text" placeholder="${isTr ? "Nakliye, garanti veya kurulum notu..." : "Shipping or warranty note..."}" /></label>
          </div>
          <p class="status-note" style="margin:8px 0">${isTr ? "MIT Ticari Uygunluk: Üretilen PDF belgeleri resmi ticari teklif/proforma niteliğindedir; 213 sayılı VUK kapsamında GİB e-Fatura veya e-Arşiv yerine geçmez." : "Commercial MIT notice: Generated PDFs are commercial quotes/proformas, not statutory tax invoices."}</p>
          <button id="qtSaveBtn" class="btn btn-primary" type="button">${isTr ? "Teklifi Kaydet" : "Save Quote"}</button>
        </div>

        <div class="card">
          <div class="card-head">
            <h3 class="card-title">${isTr ? "Kayıtlı Teklifler" : "Saved Quotes"} (${quotes.length})</h3>
          </div>
          <div class="table-wrap">
            <table class="bx-table">
              <thead><tr><th>${isTr ? "No" : "No"}</th><th>${isTr ? "Müşteri" : "Customer"}</th><th>${isTr ? "Tutar" : "Total"}</th><th>${isTr ? "Durum" : "Status"}</th><th>${isTr ? "İşlem" : "Actions"}</th></tr></thead>
              <tbody>
                ${quotes.map((q) => `<tr>
                  <td><strong style="white-space:nowrap">${esc(q.quote_no)}</strong><br/><span class="approval-meta" style="white-space:nowrap">${esc(String(q.created_at || "").slice(0, 10))}</span></td>
                  <td>${esc(q.customer_name)}</td>
                  <td style="white-space:nowrap"><strong>${Number(q.grand_total || 0).toLocaleString(isTr ? "tr-TR" : "en-US", { minimumFractionDigits: 2 })} ${esc(currSym[q.currency] || q.currency)}</strong></td>
                  <td>
                    <select class="qt-st-sel" data-qid="${q.id}">
                      ${[
                        ["Taslak", isTr ? "Taslak" : "Draft"],
                        ["Gönderildi", isTr ? "Gönderildi" : "Sent"],
                        ["Onaylandı", isTr ? "Onaylandı" : "Approved"],
                        ["Reddedildi", isTr ? "Reddedildi" : "Rejected"],
                        ["Süresi Doldu", isTr ? "Süresi Doldu" : "Expired"],
                      ].map(([st, lbl]) => `<option value="${st}" ${q.status === st ? "selected" : ""}>${lbl}</option>`).join("")}
                    </select>
                  </td>
                  <td>
                    <div style="display:flex;gap:4px">
                      <a href="/api/quotes/pdf?id=${q.id}" target="_blank" class="btn btn-teal btn-sm">PDF</a>
                      <button type="button" class="btn btn-danger btn-sm qt-del-btn" data-qid="${q.id}">${isTr ? "Sil" : "Del"}</button>
                    </div>
                  </td>
                </tr>`).join("") || `<tr><td colspan="5">${isTr ? "Henüz kaydedilmiş teklif yok." : "No quotes saved yet."}</td></tr>`}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;

    const refreshLiveTotals = () => {
      const nt = calcTotals();
      if ($("qtSub")) $("qtSub").textContent = fmt(nt.sub);
      if ($("qtDisc")) $("qtDisc").textContent = `-${fmt(nt.disc)}`;
      if ($("qtVat")) $("qtVat").textContent = fmt(nt.vat);
      if ($("qtGrand")) $("qtGrand").textContent = fmt(nt.grand);
    };
    $("qtCurr").onchange = () => { state.quoteCurr = $("qtCurr").value; renderQuotes(root); };
    $("qtLeadSel").onchange = () => {
      const l = leads.find((x) => x.business_name === $("qtLeadSel").value);
      if (!l) return;
      $("qtCustName").value = l.business_name || "";
      $("qtCustMail").value = l.email || "";
      $("qtCustPhone").value = l.phone || "";
      $("qtCustAddr").value = l.address || "";
    };
    if ($("qtInvPick")) {
      $("qtInvPick").onchange = () => {
        const it = invItems.find((x) => x.sku === $("qtInvPick").value);
        if (!it) return;
        state.quoteLines.push({ sku: it.sku, name: it.name, qty: 1, unit: it.unit || "ADET", unit_price: Number(it.sale_price || 0), discount_pct: 0, vat_rate: 20 });
        renderQuotes(root);
      };
    }
    $("qtAddLineBtn").onclick = () => {
      state.quoteLines.push({ sku: "", name: "", qty: 1, unit: "ADET", unit_price: 0, discount_pct: 0, vat_rate: 20 });
      renderQuotes(root);
    };
    root.querySelectorAll(".qt-in").forEach((el) => {
      el.oninput = () => {
        const idx = Number(el.dataset.i);
        const k = el.dataset.k;
        state.quoteLines[idx][k] = ["qty", "unit_price", "discount_pct", "vat_rate"].includes(k) ? Number(el.value || 0) : el.value;
        refreshLiveTotals();
      };
    });
    root.querySelectorAll(".qt-rm-btn").forEach((btn) => {
      btn.onclick = () => {
        state.quoteLines.splice(Number(btn.dataset.i), 1);
        if (!state.quoteLines.length) state.quoteLines.push({ sku: "", name: "", qty: 1, unit: "ADET", unit_price: 0, discount_pct: 0, vat_rate: 20 });
        renderQuotes(root);
      };
    });
    $("qtSaveBtn").onclick = async () => {
      try {
        const res = await apiPost("/api/quotes", {
          customer_name: $("qtCustName").value,
          customer_tax_id: $("qtCustTax").value,
          customer_email: $("qtCustMail").value,
          customer_phone: $("qtCustPhone").value,
          customer_address: $("qtCustAddr").value,
          currency: $("qtCurr").value,
          valid_until: $("qtValid").value,
          payment_terms: $("qtTerms").value,
          notes: $("qtNotes").value,
          items: state.quoteLines,
        });
        state.bootstrap.quotes = res.quotes;
        state.quoteLines = [{ sku: "", name: "", qty: 1, unit: "ADET", unit_price: 0, discount_pct: 0, vat_rate: 20 }];
        showToast(res.message || "Teklif kaydedildi.", "success");
        renderQuotes(root);
      } catch (e) {
        showToast(e.message, true);
      }
    };
    root.querySelectorAll(".qt-st-sel").forEach((sel) => {
      sel.onchange = async () => {
        try {
          const res = await apiPost("/api/quotes/status", { id: Number(sel.dataset.qid), status: sel.value });
          state.bootstrap.quotes = res.quotes;
          if (res.leads) state.bootstrap.leads = res.leads;
          showToast(res.message || "Durum güncellendi.", "success");
          updateChrome();
          renderQuotes(root);
        } catch (e) {
          showToast(e.message, true);
        }
      };
    });
    root.querySelectorAll(".qt-del-btn").forEach((btn) => {
      btn.onclick = async () => {
        if (!window.confirm(isTr ? "Bu teklifi silmek istiyor musunuz?" : "Delete this quote?")) return;
        try {
          const res = await apiPost("/api/quotes/delete", { id: Number(btn.dataset.qid) });
          state.bootstrap.quotes = res.quotes;
          showToast(isTr ? "Teklif silindi." : "Quote deleted.", "success");
          renderQuotes(root);
        } catch (e) {
          showToast(e.message, true);
        }
      };
    });
  }

  // ── 5. Lead Discovery (Overpass Pro + OSM + Google Maps + Validated Import) ────
  const QUICK_SECTORS = [
    { label: "Mimarlık Ofisi", label_en: "Architecture Studio", q: "Mimarlık ofisi İstanbul | 25", q_en: "Architecture studio London | 25", sub: "İç mimar & tasarım", sub_en: "Interior & design" },
    { label: "Makina / CNC", label_en: "Machinery & CNC", q: "Makina CNC fabrika İstanbul | 25", q_en: "CNC manufacturing Berlin | 25", sub: "Sanayi & üretim", sub_en: "Industrial & parts" },
    { label: "Lojistik & Nakliye", label_en: "Logistics & Freight", q: "Lojistik depo İstanbul | 25", q_en: "Logistics warehouse Rotterdam | 25", sub: "Kargo & taşımacılık", sub_en: "Warehousing & freight" },
    { label: "İnşaat & Taahhüt", label_en: "Construction", q: "İnşaat müteahhit Ankara | 25", q_en: "General contractor Austin | 25", sub: "Yapı & proje", sub_en: "Commercial builders" },
    { label: "Otel & Turizm", label_en: "Hospitality & Hotels", q: "Otel konaklama Antalya | 25", q_en: "Boutique hotel Dubai | 25", sub: "Turizm tesisleri", sub_en: "Hotels & resorts" },
    { label: "Sağlık / Klinik", label_en: "Healthcare & Clinics", q: "Klinik diş İstanbul | 25", q_en: "Dental clinic Toronto | 25", sub: "Özel sağlık merkezleri", sub_en: "Private clinics" },
    { label: "Otomotiv & Servis", label_en: "Automotive & Service", q: "Otomotiv servis yedek parça Bursa | 25", q_en: "Auto parts supplier Munich | 25", sub: "Bayi & servis", sub_en: "Parts & repair" },
    { label: "Mobilya & Dekor", label_en: "Furniture & Interiors", q: "Mobilya dekorasyon İzmir | 25", q_en: "Furniture showroom Milan | 25", sub: "Showroom & üretim", sub_en: "Showrooms & manufacturing" },
  ];

  function _safeHttpUrl(raw) {
    const s = String(raw || "").trim();
    if (!s || s === "-" || s === "Unavailable") return "";
    const withProto = /^https?:\/\//i.test(s) ? s : (/^[a-z0-9.-]+\.[a-z]{2,}(\/|$)/i.test(s) ? `https://${s}` : "");
    if (!withProto) return "";
    try {
      const u = new URL(withProto);
      return (u.protocol === "https:" || u.protocol === "http:") ? u.href : "";
    } catch (_e) {
      return "";
    }
  }

  function _scrapeTableRowsHtml(items) {
    const isTr = currentLang() === "tr";
    if (!items.length) {
      return `<tr><td colspan="7">${isTr ? "Aday firmaları görmek için bir sektör araması başlatın." : "Run a discovery query to populate candidates here."}</td></tr>`;
    }
    const sel = state.scSelectedNames || new Set();
    return items
      .map((it, idx) => {
        const bname = String(it.business_name || "").trim();
        const checked = sel.has(bname);
        const rawEmail = String(it.email || "").trim();
        const hasEmail = Boolean(rawEmail && rawEmail !== "Not found" && rawEmail !== "No website" && rawEmail !== "Not found (checked)" && rawEmail.includes("@"));
        const rawPhone = String(it.phone || "").trim();
        const phoneDigits = rawPhone.replace(/\D/g, "");
        const hasPhone = Boolean(rawPhone && rawPhone !== "Unavailable" && phoneDigits.length >= 6);
        const telHref = hasPhone ? `tel:${rawPhone.replace(/[^+\d]/g, "")}` : "";
        const safeWeb = _safeHttpUrl(it.website);
        let webLabel = "-";
        if (safeWeb) {
          try {
            const u = new URL(safeWeb);
            webLabel = u.hostname.replace(/^www\./, "") + (u.pathname && u.pathname !== "/" ? u.pathname.slice(0, 26) + (u.pathname.length > 26 ? "..." : "") : "");
          } catch (_e) {
            webLabel = safeWeb;
          }
        }
        return `<tr class="sc-row ${checked ? "is-selected" : ""}" data-sc-name="${esc(bname)}">
          <td class="sc-num-cell">
            <button type="button" class="sc-num-btn ${checked ? "active" : ""}" data-sc-pick="${esc(bname)}" title="${isTr ? "Gruplamak için seç/kaldır" : "Toggle selection for grouping"}">${idx + 1}</button>
          </td>
          <td><strong>${esc(bname)}</strong>${it.group_name ? `<br/><span class="approval-meta">${esc(it.group_name)}</span>` : ""}</td>
          <td>${scoreBadge(it.score)}</td>
          <td class="sc-email-cell">${hasEmail ? `<a class="sc-cell-link" href="mailto:${esc(rawEmail)}">${esc(rawEmail)}</a>` : `<span class="approval-meta">-</span>`}</td>
          <td class="sc-phone-cell">${hasPhone ? `<a class="sc-cell-link sc-phone-link" href="${esc(telHref)}">${esc(rawPhone)}</a><button type="button" class="sc-mini-pick-tag ${checked ? "active" : ""}" data-sc-pick="${esc(bname)}" title="${isTr ? "Bu numarayı gruba ekle/çıkar" : "Select this number for grouping"}">${checked ? '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"></polyline></svg>' : "+"}</button>` : `<span class="approval-meta">-</span>`}</td>
          <td class="sc-web-cell">${safeWeb ? `<a class="sc-cell-link sc-web-link" href="${esc(safeWeb)}" target="_blank" rel="noopener noreferrer" title="${esc(safeWeb)}">${esc(webLabel)}</a>` : `<span class="approval-meta">-</span>`}</td>
          <td class="sc-act-cell">
            <div class="sc-row-actions">
              <button type="button" class="btn btn-secondary btn-sm sc-act-crm" data-sc-idx="${idx}" title="${isTr ? "CRM'e kaydet / aç" : "Save to CRM"}">${isTr ? "CRM" : "CRM"}</button>
              <button type="button" class="btn btn-secondary btn-sm sc-act-mail" data-sc-idx="${idx}" ${hasEmail ? "" : "disabled"} title="${isTr ? "Mail Stüdyosu'nda tek tıkla aç" : "Open in Mail Studio"}">${isTr ? "Mail At" : "Email"}</button>
              <button type="button" class="btn btn-primary btn-sm sc-act-queue" data-sc-idx="${idx}" ${hasEmail ? "" : "disabled"} title="${isTr ? "Mail hunisine/kuyruğuna ekle" : "Add to Mail Funnel Queue"}">${isTr ? "Huni" : "Queue"}</button>
            </div>
          </td>
        </tr>`;
      })
      .join("");
  }

  function _bindScrapeRowActions() {
    const body = $("scResultsBody");
    if (!body) return;
    const isTr = currentLang() === "tr";
    const getItems = () => (state.bootstrap && state.bootstrap.scrape_status && state.bootstrap.scrape_status.items) || [];
    body.querySelectorAll("[data-sc-pick]").forEach((btn) => {
      btn.onclick = (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        const nm = btn.dataset.scPick;
        if (!nm) return;
        if (!state.scSelectedNames) state.scSelectedNames = new Set();
        if (state.scSelectedNames.has(nm)) {
          state.scSelectedNames.delete(nm);
        } else {
          state.scSelectedNames.add(nm);
        }
        body.innerHTML = _scrapeTableRowsHtml(getItems());
        _bindScrapeRowActions();
        _updateScSelectionHud();
      };
    });
    body.querySelectorAll(".sc-act-crm").forEach((btn) => {
      btn.onclick = async () => {
        const it = getItems()[Number(btn.dataset.scIdx)];
        if (!it) return;
        try {
          const res = await apiPost("/api/leads/bulk-group", {
            group_name: it.group_name || (isTr ? "Keşif Aktarımı" : "Discovery"),
            names: [it.business_name],
            items: [it],
          });
          state.bootstrap.leads = res.leads;
          updateChrome();
          showToast(isTr ? `'${it.business_name}' CRM'e aktarıldı.` : `Saved '${it.business_name}' to CRM.`, "success");
        } catch (err) { showToast(err.message, true); }
      };
    });
    body.querySelectorAll(".sc-act-mail").forEach((btn) => {
      btn.onclick = () => {
        const it = getItems()[Number(btn.dataset.scIdx)];
        if (!it) return;
        state.pendingMailLead = it;
        navigate("mail");
      };
    });
    body.querySelectorAll(".sc-act-queue").forEach((btn) => {
      btn.onclick = async () => {
        const it = getItems()[Number(btn.dataset.scIdx)];
        if (!it || !String(it.email || "").includes("@")) return;
        try {
          await apiPost("/api/mail/queue/enqueue", { items: [it] });
          showToast(isTr ? `'${it.business_name}' mail hunisine eklendi.` : `Added '${it.business_name}' to funnel queue.`, "success");
          updateChrome();
        } catch (err) { showToast(err.message, true); }
      };
    });
    const selAllBtn = $("scSelectAllBtn");
    if (selAllBtn) selAllBtn.textContent = isTr ? "Tümünü Seç" : "Select All";
  }

  function _updateScSelectionHud() {
    const isTr = currentLang() === "tr";
    const cnt = state.scSelectedNames ? state.scSelectedNames.size : 0;
    const badge = $("scSelectedCount");
    if (badge) badge.textContent = isTr ? `${cnt} seçili` : `${cnt} selected`;
    const gBtn = $("scGroupSelectedBtn");
    if (gBtn) gBtn.disabled = cnt === 0;
    const eBtn = $("scEnqueueSelectedBtn");
    if (eBtn) eBtn.disabled = cnt === 0;
  }

  const _SC_CITY_CENTERS = {
    istanbul: [41.0082, 28.9784, 10.6, "İstanbul"],
    ankara: [39.9334, 32.8597, 10.8, "Ankara"],
    izmir: [38.4237, 27.1428, 10.8, "İzmir"],
    bursa: [40.1885, 29.0610, 11.0, "Bursa"],
    antalya: [36.8969, 30.7133, 11.0, "Antalya"],
    kocaeli: [40.7654, 29.9408, 11.0, "Kocaeli"],
    adana: [37.0000, 35.3213, 11.0, "Adana"],
    konya: [37.8746, 32.4932, 11.0, "Konya"],
    gaziantep: [37.0662, 37.3833, 11.0, "Gaziantep"],
    berlin: [52.5200, 13.4050, 10.8, "Berlin"],
    munich: [48.1351, 11.5820, 11.0, "Munich"],
    munih: [48.1351, 11.5820, 11.0, "Münih"],
    london: [51.5072, -0.1276, 10.6, "London"],
    londra: [51.5072, -0.1276, 10.6, "Londra"],
    paris: [48.8566, 2.3522, 10.8, "Paris"],
    amsterdam: [52.3676, 4.9041, 11.0, "Amsterdam"],
    rotterdam: [51.9244, 4.4777, 11.0, "Rotterdam"],
    milan: [45.4642, 9.1900, 11.0, "Milan"],
    milano: [45.4642, 9.1900, 11.0, "Milano"],
    madrid: [40.4168, -3.7038, 10.8, "Madrid"],
    dubai: [25.2048, 55.2708, 10.8, "Dubai"],
    austin: [30.2672, -97.7431, 10.8, "Austin"],
    toronto: [43.6532, -79.3832, 10.8, "Toronto"],
    "new york": [40.7128, -74.0060, 10.5, "New York"],
    tokyo: [35.6895, 139.6917, 10.5, "Tokyo"],
  };

  const _SC_COUNTRY_CENTERS = {
    TR: [39.9334, 32.8597, 5.8, "Türkiye"],
    DE: [51.1657, 10.4515, 5.6, "Germany"],
    GB: [53.4808, -2.2426, 5.6, "United Kingdom"],
    US: [39.8283, -98.5795, 3.8, "United States"],
    AE: [25.2048, 55.2708, 8.8, "UAE"],
    FR: [46.6034, 2.2137, 5.4, "France"],
    NL: [52.1326, 5.2913, 6.8, "Netherlands"],
    IT: [42.8333, 12.8333, 5.5, "Italy"],
    ES: [40.4637, -3.7492, 5.4, "Spain"],
  };

  function _normalizeScLookup(str) {
    return String(str || "")
      .replace(/İ/g, "i")
      .replace(/I/g, "i")
      .replace(/ı/g, "i")
      .replace(/ü/g, "u")
      .replace(/ö/g, "o")
      .replace(/ş/g, "s")
      .replace(/ğ/g, "g")
      .replace(/ç/g, "c")
      .toLowerCase();
  }

  function _firstScrapeQueryLine(raw) {
    const line = String(raw || "").split(/\r?\n/).map((s) => s.trim()).find(Boolean) || "";
    return line.split("|")[0].trim();
  }

  function _resolveMiniMapCenter(queryRaw, regionCode) {
    const qNorm = _normalizeScLookup(_firstScrapeQueryLine(queryRaw));
    const keys = Object.keys(_SC_CITY_CENTERS);
    for (let i = 0; i < keys.length; i++) {
      if (qNorm.includes(keys[i])) {
        const c = _SC_CITY_CENTERS[keys[i]];
        return { lat: c[0], lng: c[1], zoom: c[2], label: c[3] };
      }
    }
    const cc = String(regionCode || "TR:tr").split(":")[0].toUpperCase();
    const fc = _SC_COUNTRY_CENTERS[cc] || _SC_COUNTRY_CENTERS.TR;
    return { lat: fc[0], lng: fc[1], zoom: fc[2], label: fc[3] };
  }

  function _buildGmapsSearchUrl(queryRaw, regionCode) {
    const qLine = _firstScrapeQueryLine(queryRaw);
    const cc = String(regionCode || "TR:tr").split(":")[0].toUpperCase();
    const full = qLine || ((_SC_COUNTRY_CENTERS[cc] && _SC_COUNTRY_CENTERS[cc][3]) || "Istanbul");
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(full)}`;
  }

  function _syncMiniMapControls(itemsOverride) {
    const frame = $("scMiniMapFrame");
    const qVal = ($("scQueries") && $("scQueries").value) || "";
    const rVal = ($("scRegion") && $("scRegion").value) || "TR:tr";
    const engVal = ($("scEngine") && $("scEngine").value) || "overpass";
    const isTr = currentLang() === "tr";
    const center = _resolveMiniMapCenter(qVal, rVal);
    const items = Array.isArray(itemsOverride)
      ? itemsOverride
      : ((state.bootstrap && state.bootstrap.scrape_status && state.bootstrap.scrape_status.items) || []);
    const pinCount = items.filter((it) => it && it.lat != null && it.lng != null && Number.isFinite(Number(it.lat)) && Number.isFinite(Number(it.lng))).length;

    const gLink = $("scGmapsOpenLink");
    if (gLink) gLink.href = _buildGmapsSearchUrl(qVal, rVal);

    const engBadge = $("scMiniEngineBadge");
    if (engBadge) {
      engBadge.textContent = engVal === "maps" ? "Google Maps" : engVal === "osm" ? "Nominatim" : "Overpass Pro";
      engBadge.className = `badge ${engVal === "maps" ? "badge-info" : "badge-ok"}`;
    }

    const noteEl = $("scMiniModeNote");
    if (noteEl) {
      noteEl.textContent = engVal === "maps"
        ? tr("sc_minimap_gmaps_note", isTr ? "Google Maps güvenlik nedeniyle doğrudan gömülü pencereyi engeller. Çekilen koordinatlar burada canlı akar; tek tıkla Google Maps aramasını açabilirsiniz." : "Google Maps blocks external iframe embeds. Extracted pins stream live here and one click opens Google Maps.")
        : tr("sc_minimap_osm_note", isTr ? "Bulunan her işletmenin pini haritada canlı olarak belirir." : "Pins appear live on the map as each company is discovered.");
    }

    const cntEl = $("scMiniPinCount");
    if (cntEl) cntEl.textContent = isTr ? `${pinCount} pin` : `${pinCount} pins`;

    const locEl = $("scMiniCenterLabel");
    if (locEl) locEl.textContent = center.label;

    if (frame && frame.contentWindow) {
      try {
        frame.contentWindow.postMessage({ type: "fx-mini-center", lat: center.lat, lng: center.lng, zoom: center.zoom, label: isTr ? `${center.label} · ${pinCount} pin` : `${center.label} · ${pinCount} pins` }, window.location.origin);
        if (pinCount > 0) {
          frame.contentWindow.postMessage({ type: "fx-mini-pins", items }, window.location.origin);
        }
      } catch (_e) { /* iframe initializing */ }
    }
  }

  function renderScrape(root) {
    const isTr = currentLang() === "tr";
    const st = state.bootstrap.scrape_status || {};
    const appSt = state.bootstrap.app_settings || {};
    const defaultRegion = `${(appSt.search_country || "TR").toUpperCase()}:${(appSt.search_lang || "tr").toLowerCase()}`;
    const items = st.items || [];
    const pinCount = items.filter((it) => it && it.lat != null && it.lng != null).length;
    const prefill = state.pendingScrapeQuery || (isTr ? "Mimarlık ofisi İstanbul | 25" : "Architecture studio London | 25");
    state.pendingScrapeQuery = "";
    const imp = state.importPreview;
    const initCenter = _resolveMiniMapCenter(prefill, defaultRegion);
    const initGmapsUrl = _buildGmapsSearchUrl(prefill, defaultRegion);
    const miniOpen = state.scMiniMapOpen !== false;

    root.innerHTML = `
      <div class="sc-top-split" id="scTopSplit">
        <div class="card sc-query-card" id="scQueryCard">
          <div class="card-head" style="gap:8px;flex-wrap:wrap">
            <h3 class="card-title">${esc(tr("sc_title", "B2B Lead Discovery"))}</h3>
            <div style="display:flex;align-items:center;gap:6px">
              <span class="badge badge-ok">${isTr ? "Overpass Pro + 8 İşçi" : "Overpass Pro + 8 Workers"}</span>
              <button id="scStartTourBtn" type="button" class="btn btn-secondary btn-sm" data-tip="${isTr ? "Bu sayfadaki her alanı örneklerle baloncuk üzerinden anlatır." : "Walk through Discovery controls with real examples."}">? ${esc(tr("sc_minimap_bubble_btn", isTr ? "Baloncukla Anlat" : "Bubble Tour"))}</button>
            </div>
          </div>
          <label class="full-label">
            ${esc(tr("sc_queries_lbl", "Ordered Queries & Quotas"))}
            <textarea id="scQueries" rows="4" placeholder="Mimarlık ofisi İstanbul | 25&#10;Architecture studio Berlin | 15">${esc(prefill)}</textarea>
          </label>
          <div class="form-grid" style="margin-top:10px">
            <label>${esc(tr("sc_region_lbl", "Target Country / Language"))}
              <select id="scRegion">
                ${[
                  ["TR:tr", isTr ? "Türkiye (TR / tr)" : "Turkey (TR / tr)"],
                  ["DE:de", isTr ? "Almanya (DE / de)" : "Germany (DE / de)"],
                  ["GB:en", isTr ? "İngiltere (GB / en)" : "United Kingdom (GB / en)"],
                  ["US:en", isTr ? "ABD (US / en)" : "United States (US / en)"],
                  ["AE:en", isTr ? "BAE / Dubai (AE / en)" : "UAE / Dubai (AE / en)"],
                  ["FR:fr", isTr ? "Fransa (FR / fr)" : "France (FR / fr)"],
                  ["NL:nl", isTr ? "Hollanda (NL / nl)" : "Netherlands (NL / nl)"],
                  ["IT:it", isTr ? "İtalya (IT / it)" : "Italy (IT / it)"],
                  ["ES:es", isTr ? "İspanya (ES / es)" : "Spain (ES / es)"],
                ].map(([v, l]) => `<option value="${v}" ${defaultRegion === v ? "selected" : ""}>${l}</option>`).join("")}
              </select>
            </label>
            <label>${esc(tr("sc_engine_lbl", "Discovery Engine"))}
              <select id="scEngine">
                <option value="overpass" selected>OSM Overpass Pro (${isTr ? "Hızlı / Önbellekli" : "Fast / Cached"})</option>
                <option value="osm">OpenStreetMap Nominatim</option>
                <option value="maps">Google Maps (Selenium)</option>
              </select>
            </label>
            <label>${esc(tr("sc_quota_lbl", "Default Quota"))}
              <input id="scQuota" type="number" min="1" max="100" value="25" />
            </label>
          </div>
          <label class="check-line"><input id="scAutoSave" type="checkbox" checked /> ${esc(tr("sc_autosave_lbl", "Automatically save discovered leads into CRM"))}</label>
          <div class="toolbar-row" style="margin-top:12px">
            <button id="scStartBtn" class="btn btn-primary" type="button" ${st.running ? "disabled" : ""} data-tip="${isTr ? "Seçili bölge ve motor üzerinden açık kaynak firma keşfini başlatır." : "Start open-source B2B business discovery using the selected engine."}">${esc(tr("sc_start_btn", "Start Discovery"))}</button>
            <button id="scStopBtn" class="btn btn-danger" type="button" ${st.running ? "" : "disabled"} data-tip="${isTr ? "Çalışan keşif işçisini güvenli biçimde durdurur." : "Safely stop the running discovery worker."}">${esc(tr("sc_stop_btn", "Stop"))}</button>
          </div>
          <p class="status-note" id="scStatusLine" style="margin-top:10px">${esc((!st.status || st.status === "Idle") ? (isTr ? "Hazır" : "Idle") : st.status)}</p>
          <div class="sc-preset-block">
            <div style="font-size:11.5px;font-weight:700;color:var(--bx-muted);margin-bottom:6px">${isTr ? "Tek Tık Sektör Şablonları" : "Quick Sector Presets"}</div>
            <div class="sector-chip-grid">
              ${QUICK_SECTORS.map((s) => `<button type="button" class="sector-chip sc-quick-sector" data-q="${esc(isTr ? s.q : s.q_en)}"><strong>${esc(isTr ? s.label : s.label_en)}</strong><span>${esc(isTr ? s.sub : s.sub_en)}</span></button>`).join("")}
            </div>
          </div>
        </div>

        <div class="card sc-minimap-card sc-minimap-equal" id="scMiniMapCard">
          <div class="card-head sc-minimap-head">
            <div class="sc-minimap-title-row">
              <h3 class="card-title">${esc(tr("sc_minimap_title", isTr ? "Canlı Keşif Mini Haritası" : "Live Discovery Mini Map"))}</h3>
              <span id="scMiniEngineBadge" class="badge badge-ok">Overpass Pro</span>
              <span id="scMiniPinCount" class="badge badge-muted">${isTr ? `${pinCount} pin` : `${pinCount} pins`}</span>
              <span id="scMiniCenterLabel" class="approval-meta">${esc(initCenter.label)}</span>
            </div>
            <div class="sc-minimap-actions">
              <a id="scGmapsOpenLink" class="btn btn-secondary btn-sm" href="${esc(initGmapsUrl)}" target="_blank" rel="noopener noreferrer">${esc(tr("sc_minimap_open_gmaps", isTr ? "Google Maps'te Aç" : "Open in Google Maps"))}</a>
              <button id="scMiniMapToggleBtn" class="btn btn-secondary btn-sm" type="button">${esc(miniOpen ? tr("sc_minimap_hide", isTr ? "Haritayı Gizle" : "Hide Map") : tr("sc_minimap_show", isTr ? "Haritayı Göster" : "Show Map"))}</button>
            </div>
          </div>
          <div class="sc-minimap-note" id="scMiniModeNote">${esc(tr("sc_minimap_osm_note", isTr ? "Bulunan her işletmenin pini haritada canlı olarak belirir." : "Pins appear live on the map as each company is discovered."))}</div>
          <div id="scMiniMapWrap" class="sc-minimap-wrap sc-minimap-fill" ${miniOpen ? "" : "hidden"}>
            <iframe id="scMiniMapFrame" class="sc-minimap-frame" loading="eager" src="/map-viewer?embed=1&amp;mini=1&amp;mode=scrape&amp;lang=${currentLang()}&amp;theme=${encodeURIComponent(state.theme || "light")}&amp;lat=${encodeURIComponent(initCenter.lat)}&amp;lng=${encodeURIComponent(initCenter.lng)}&amp;zoom=${encodeURIComponent(initCenter.zoom)}" title="${esc(tr("sc_minimap_title", isTr ? "Canlı Keşif Mini Haritası" : "Live Discovery Mini Map"))}"></iframe>
          </div>
        </div>
      </div>

      <div class="card sc-results-full" id="scResultsCard" style="margin-top:14px">
        <div class="card-head" style="flex-wrap:wrap;gap:8px">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
            <h3 class="card-title">${esc(tr("sc_results_title", "Discovered Candidates"))} (<span id="scResultsCount">${items.length}</span>)</h3>
            <span id="scSelectedCount" class="badge badge-muted">${isTr ? `${(state.scSelectedNames || new Set()).size} seçili` : `${(state.scSelectedNames || new Set()).size} selected`}</span>
          </div>
          <button id="scPushMapBtn" class="btn btn-secondary btn-sm" type="button">${esc(tr("sc_view_map_btn", "View on 3D Map"))}</button>
        </div>
        <div class="sc-group-bar">
          <button id="scSelectAllBtn" type="button" class="btn btn-secondary btn-sm">${isTr ? "Tümünü Seç" : "Select All"}</button>
          <input id="scGroupNameInput" type="text" placeholder="${isTr ? "Yeni grup adı (ör. Sıcak Şube)" : "Group name (e.g. Hot Leads)"}" style="flex:1;min-width:170px;max-width:280px;padding:6px 10px;font-size:12.5px" />
          <button id="scGroupSelectedBtn" type="button" class="btn btn-secondary btn-sm" ${(state.scSelectedNames || new Set()).size ? "" : "disabled"}>${isTr ? "Seçilenleri Grupla" : "Group Selected"}</button>
          <button id="scEnqueueSelectedBtn" type="button" class="btn btn-primary btn-sm" ${(state.scSelectedNames || new Set()).size ? "" : "disabled"}>${isTr ? "Mail Hunisine Dağıt" : "Send to Mail Funnel"}</button>
        </div>
        <div class="table-wrap">
          <table class="bx-table sc-results-table">
            <thead><tr><th style="width:42px">#</th><th>${esc(tr("th_business", "Business"))}</th><th>${esc(tr("th_score", "Score"))}</th><th>${esc(tr("th_email", "Email"))}</th><th>${esc(tr("th_phone", "Phone"))}</th><th>${esc(tr("th_website", "Website"))}</th><th>${isTr ? "İç Aktarım / Mail" : "Transfer / Outreach"}</th></tr></thead>
            <tbody id="scResultsBody">${_scrapeTableRowsHtml(items)}</tbody>
          </table>
        </div>
      </div>

      <div class="card" style="margin-top:14px">
        <div class="card-head" style="flex-wrap:wrap;gap:8px">
          <div>
            <h3 class="card-title">${isTr ? "Doğrulamalı CSV / JSON Veri İçe Aktarma & Mükerrer Kontrolü" : "Validated CSV / JSON Lead Import & Deduplication Preview"}</h3>
            <p class="status-note" style="margin-top:2px">${isTr ? "Dış kaynaklı veya scraper çıktılarını CRM'e yazmadan önce bozuk e-postaları tespit edin, mükerrer (yinelenen) firmaları atlayın ve önizleyin." : "Validate scraped or external CSV/JSON lists, detect malformed emails, and skip duplicates before committing to CRM."}</p>
          </div>
          <label class="btn btn-secondary btn-sm" style="cursor:pointer">
            ${isTr ? "CSV / JSON Dosyası Seç" : "Load CSV / JSON File"}
            <input id="impFileInput" type="file" accept=".csv,.json,.txt" class="sr-only" />
          </label>
        </div>
        <label class="full-label">
          ${isTr ? "CSV (business_name,email,phone,website,address,stage) veya JSON dizisi yapıştırın" : "Paste CSV (business_name,email,phone,website,address,stage) or JSON array"}
          <textarea id="impRawText" rows="4" placeholder="business_name,email,phone,website,address,stage&#10;Anadolu Mühendislik,info@anadolu.example,+902120000000,https://anadolu.example,İstanbul,New">${esc(state.importRawText || "")}</textarea>
        </label>
        <div class="toolbar-row" style="margin-top:10px;flex-wrap:wrap">
          <input id="impGroupName" type="text" value="${isTr ? "İçe Aktarılan Liste" : "Imported Batch"}" placeholder="${isTr ? "Grup / Kaynak Adı" : "Group / Source Name"}" style="width:210px" />
          <button id="impPreviewBtn" class="btn btn-secondary" type="button" data-tip="${isTr ? "Veritabanına kaydetmeden önce satırları doğrular ve mükerrer kayıt sayısını gösterir." : "Dry-run validation and duplicate check without saving."}">${isTr ? "Doğrula & Önizle" : "Validate & Preview"}</button>
          <button id="impCommitBtn" class="btn btn-teal" type="button" data-tip="${isTr ? "Yalnızca geçerli ve tekil kayıtları tek işlemde CRM'e aktarır." : "Import only valid, non-duplicate rows into CRM atomically."}">${isTr ? "Geçerli Kayıtları CRM'e Aktar" : "Commit Valid Leads to CRM"}</button>
        </div>
        ${imp && imp.summary ? `
          <div style="margin-top:12px">
            <div class="toolbar-row" style="margin-bottom:8px;flex-wrap:wrap">
              <span class="badge badge-info">${isTr ? "Toplam Satır:" : "Total Rows:"} ${imp.summary.total}</span>
              <span class="badge badge-ok">${isTr ? "Aktarıma Hazır:" : "Ready:"} ${imp.summary.ready}</span>
              <span class="badge badge-muted">${isTr ? "Atlanan Mükerrer:" : "Duplicates Skipped:"} ${imp.summary.duplicates}</span>
              <span class="badge ${imp.summary.invalid ? "badge-danger" : "badge-muted"}">${isTr ? "Hatalı Satır:" : "Invalid:"} ${imp.summary.invalid}</span>
            </div>
            <div class="table-wrap" style="max-height:220px;overflow:auto">
              <table class="op-table">
                <thead><tr><th>#</th><th>${isTr ? "İşletme" : "Business"}</th><th>${isTr ? "E-posta" : "Email"}</th><th>${isTr ? "Web Sitesi" : "Website"}</th><th>${isTr ? "Durum" : "Status"}</th><th>${isTr ? "Açıklama" : "Detail"}</th></tr></thead>
                <tbody>
                  ${(imp.preview || []).map((r) => `<tr>
                    <td>${r.row}</td>
                    <td><strong>${esc(r.business_name)}</strong></td>
                    <td>${esc(r.email || "-")}</td>
                    <td>${esc(r.website || "-")}</td>
                    <td><span class="badge ${r.status === "ready" ? "badge-ok" : r.status === "duplicate" ? "badge-muted" : "badge-danger"}">${esc(r.status === "ready" ? (isTr ? "Hazır" : "Ready") : r.status === "duplicate" ? (isTr ? "Mükerrer" : "Duplicate") : (isTr ? "Hatalı" : "Invalid"))}</span></td>
                    <td>${esc(r.note || "")}</td>
                  </tr>`).join("")}
                </tbody>
              </table>
            </div>
          </div>
        ` : ""}
      </div>
    `;

    root.querySelectorAll(".sc-quick-sector").forEach((btn) => {
      btn.onclick = () => {
        const ta = $("scQueries");
        if (ta) ta.value = btn.dataset.q;
        if ($("scEngine")) $("scEngine").value = "overpass";
        _syncMiniMapControls();
      };
    });
    if ($("scStartTourBtn")) {
      $("scStartTourBtn").onclick = () => startTour(0, "scrape");
    }
    if ($("scMiniMapToggleBtn")) {
      $("scMiniMapToggleBtn").onclick = () => {
        state.scMiniMapOpen = !(state.scMiniMapOpen !== false);
        const wrap = $("scMiniMapWrap");
        if (wrap) wrap.hidden = !state.scMiniMapOpen;
        $("scMiniMapToggleBtn").textContent = state.scMiniMapOpen
          ? tr("sc_minimap_hide", isTr ? "Haritayı Gizle" : "Hide Map")
          : tr("sc_minimap_show", isTr ? "Haritayı Göster" : "Show Map");
      };
    }
    let _scMapDebounce = null;
    if ($("scQueries")) {
      $("scQueries").addEventListener("input", () => {
        clearTimeout(_scMapDebounce);
        _scMapDebounce = setTimeout(() => _syncMiniMapControls(), 220);
      });
    }
    if ($("scRegion")) $("scRegion").addEventListener("change", () => _syncMiniMapControls());
    if ($("scEngine")) $("scEngine").addEventListener("change", () => _syncMiniMapControls());
    if ($("scMiniMapFrame")) {
      $("scMiniMapFrame").addEventListener("load", () => {
        setTimeout(() => _syncMiniMapControls(), 120);
      });
    }
    if ($("impFileInput")) {
      $("impFileInput").onchange = (ev) => {
        const f = ev.target.files && ev.target.files[0];
        if (!f) return;
        const reader = new FileReader();
        reader.onload = () => {
          state.importRawText = String(reader.result || "");
          if ($("impRawText")) $("impRawText").value = state.importRawText;
        };
        reader.readAsText(f, "utf-8");
      };
    }
    if ($("impPreviewBtn")) {
      $("impPreviewBtn").onclick = async () => {
        state.importRawText = $("impRawText").value;
        try {
          const res = await apiPost("/api/leads/import-preview", {
            raw_text: state.importRawText,
            group_name: $("impGroupName").value,
          });
          state.importPreview = res;
          showToast(isTr ? `${res.summary.ready} geçerli kayıt doğrulandı (${res.summary.duplicates} mükerrer atlandı).` : `Validated ${res.summary.ready} lead(s) (${res.summary.duplicates} duplicate(s) skipped).`, "success");
          renderScrape(root);
        } catch (err) {
          showToast(err.message, true);
        }
      };
    }
    if ($("impCommitBtn")) {
      $("impCommitBtn").onclick = async () => {
        state.importRawText = $("impRawText").value;
        try {
          const res = await apiPost("/api/leads/import-commit", {
            raw_text: state.importRawText,
            group_name: $("impGroupName").value,
          });
          state.bootstrap.leads = res.leads;
          state.importPreview = null;
          state.importRawText = "";
          updateChrome();
          showToast(isTr ? `${res.imported} yeni kayıt CRM veritabanına aktarıldı.` : `Imported ${res.imported} validated lead(s) into CRM.`, "success");
          renderScrape(root);
        } catch (err) {
          showToast(err.message, true);
        }
      };
    }
    $("scStartBtn").onclick = async () => {
      try {
        const regVal = ($("scRegion") && $("scRegion").value) || "TR:tr";
        const [searchCountry, searchLang] = regVal.split(":");
        const res = await apiPost("/api/scrape/start", {
          queries: $("scQueries").value,
          engine: $("scEngine").value,
          count: Number($("scQuota").value || 25),
          search_country: searchCountry || "TR",
          search_lang: searchLang || "tr",
          auto_save: $("scAutoSave").checked,
        });
        state.bootstrap.scrape_status = res.status;
        if ($("scStartBtn")) $("scStartBtn").disabled = true;
        if ($("scStopBtn")) $("scStopBtn").disabled = false;
        if ($("scStatusLine")) $("scStatusLine").textContent = res.status.status || "";
        startScrapePolling();
      } catch (e) {
        showToast(e.message, true);
      }
    };
    $("scStopBtn").onclick = async () => {
      await apiPost("/api/scrape/stop", {});
      showToast(isTr ? "Durdurma sinyali gönderildi." : "Stop signal sent to discovery worker.");
    };
    $("scPushMapBtn").onclick = () => navigate("map");
    _bindScrapeRowActions();
    _updateScSelectionHud();
    if ($("scSelectAllBtn")) {
      $("scSelectAllBtn").onclick = () => {
        const curItems = (state.bootstrap && state.bootstrap.scrape_status && state.bootstrap.scrape_status.items) || [];
        if (!state.scSelectedNames) state.scSelectedNames = new Set();
        const allPicked = curItems.length > 0 && curItems.every((it) => state.scSelectedNames.has(String(it.business_name || "").trim()));
        if (allPicked) {
          state.scSelectedNames.clear();
        } else {
          curItems.forEach((it) => {
            const nm = String(it.business_name || "").trim();
            if (nm) state.scSelectedNames.add(nm);
          });
        }
        if ($("scResultsBody")) $("scResultsBody").innerHTML = _scrapeTableRowsHtml(curItems);
        _bindScrapeRowActions();
        _updateScSelectionHud();
      };
    }
    if ($("scGroupSelectedBtn")) {
      $("scGroupSelectedBtn").onclick = async () => {
        const names = Array.from(state.scSelectedNames || []);
        const gName = ($("scGroupNameInput") && $("scGroupNameInput").value.trim()) || "";
        if (!names.length) return;
        if (!gName) {
          showToast(isTr ? "Lütfen bir grup adı yazın." : "Enter a group name first.", true);
          if ($("scGroupNameInput")) $("scGroupNameInput").focus();
          return;
        }
        const curItems = (state.bootstrap && state.bootstrap.scrape_status && state.bootstrap.scrape_status.items) || [];
        const pickedItems = curItems.filter((it) => state.scSelectedNames.has(String(it.business_name || "").trim()));
        try {
          const res = await apiPost("/api/leads/bulk-group", { group_name: gName, names, items: pickedItems });
          state.bootstrap.leads = res.leads;
          curItems.forEach((it) => {
            if (state.scSelectedNames.has(String(it.business_name || "").trim())) it.group_name = gName;
          });
          if ($("scResultsBody")) $("scResultsBody").innerHTML = _scrapeTableRowsHtml(curItems);
          _bindScrapeRowActions();
          showToast(isTr ? `${res.updated} firma '${gName}' grubuna eklendi.` : `Grouped ${res.updated} lead(s) into '${gName}'.`, "success");
          updateChrome();
        } catch (err) {
          showToast(err.message, true);
        }
      };
    }
    if ($("scEnqueueSelectedBtn")) {
      $("scEnqueueSelectedBtn").onclick = async () => {
        const curItems = (state.bootstrap && state.bootstrap.scrape_status && state.bootstrap.scrape_status.items) || [];
        const withMail = curItems.filter((it) => {
          const nm = String(it.business_name || "").trim();
          const em = String(it.email || "").trim();
          return state.scSelectedNames.has(nm) && em.includes("@");
        });
        if (!withMail.length) {
          showToast(isTr ? "Seçili kayıtlarda geçerli e-posta adresi bulunamadı." : "No valid emails among selected rows.", true);
          return;
        }
        try {
          const res = await apiPost("/api/mail/queue/enqueue", { items: withMail });
          showToast(isTr ? `${res.added || withMail.length} firma gönderim kuyruğuna eklendi.` : `Queued ${res.added || withMail.length} lead(s).`, "success");
          updateChrome();
        } catch (err) {
          showToast(err.message, true);
        }
      };
    }
    if (st.running) startScrapePolling();
  }

  function startScrapePolling() {
    clearInterval(state.scrapePollTimer);
    state.scrapePollTimer = setInterval(async () => {
      if (state.view !== "scrape") {
        clearInterval(state.scrapePollTimer);
        return;
      }
      try {
        const st = await apiGet("/api/scrape/status");
        state.bootstrap.scrape_status = st;
        // Update ONLY status & results DOM so user textarea edits are never wiped!
        const liveItems = st.items || [];
        if ($("scStatusLine")) $("scStatusLine").textContent = st.status || "";
        if ($("scResultsCount")) $("scResultsCount").textContent = String(liveItems.length);
        if ($("scResultsBody")) {
          $("scResultsBody").innerHTML = _scrapeTableRowsHtml(liveItems);
          _bindScrapeRowActions();
        }
        _updateScSelectionHud();
        _syncMiniMapControls(liveItems);
        if ($("scStartBtn")) $("scStartBtn").disabled = Boolean(st.running);
        if ($("scStopBtn")) $("scStopBtn").disabled = !st.running;
        if (!st.running) {
          clearInterval(state.scrapePollTimer);
          const bs = await apiGet("/api/bootstrap");
          state.bootstrap = bs;
          updateChrome();
        }
      } catch (_) {}
    }, 1800);
  }

  // ── 6. OpenFreeMap 3D Territory View + ERP Command Center ───
  function _parseRegionLabel(address) {
    const raw = String(address || "").trim();
    if (!raw || raw === "Unavailable") return "Belirtilmemiş";
    const parts = raw.split(",").map((p) => p.trim()).filter(Boolean);
    return parts.length >= 2 ? parts[parts.length - 1] : parts[0];
  }

  function renderMap(root) {
    const isTr = currentLang() === "tr";
    const bs = state.bootstrap || {};
    const allLeads = bs.leads || [];
    const leads = allLeads.filter((l) => state.mapStageFilter === "All" || (l.stage || "New") === state.mapStageFilter);
    const geoLeads = leads.filter((l) => l.lat != null && l.lng != null);
    const unlocatedCount = allLeads.length - allLeads.filter((l) => l.lat != null && l.lng != null).length;
    const coveragePct = allLeads.length ? Math.round(((allLeads.length - unlocatedCount) / allLeads.length) * 100) : 0;
    const totalVal = geoLeads.reduce((s, l) => s + Number(l.estimated_value || 0), 0);
    const avgScore = geoLeads.length ? Math.round(geoLeads.reduce((s, l) => s + Number(l.score || 0), 0) / geoLeads.length) : 0;
    const hotCount = geoLeads.filter((l) => Number(l.score || 0) >= 70).length;

    const byRegion = {};
    geoLeads.forEach((l) => {
      const reg = _parseRegionLabel(l.address);
      byRegion[reg] = byRegion[reg] || { region: reg, count: 0, hot: 0, value: 0, first: l };
      byRegion[reg].count += 1;
      if (Number(l.score || 0) >= 70) byRegion[reg].hot += 1;
      byRegion[reg].value += Number(l.estimated_value || 0);
    });
    const regionRows = Object.values(byRegion).sort((a, b) => b.count - a.count || b.value - a.value).slice(0, 8);

    root.innerHTML = `
      <div class="map-pipeline-card">
        <div class="map-pipeline-bar">
          <div class="toolbar-row">
            <select id="mapStageSel" aria-label="${isTr ? "Aşamaya göre filtrele" : "Filter map pins by stage"}">
              <option value="All">${esc(tr("map_all_stages", "All Stages"))}</option>
              ${(bs.stages || []).map((s) => `<option value="${esc(s)}" ${state.mapStageFilter === s ? "selected" : ""}>${esc(stageLabel(s))}</option>`).join("")}
            </select>
            <select id="mapFocusSel">
              <option value="">${esc(tr("map_focus_ph", "Select lead to focus..."))}</option>
              ${leads.map((l) => `<option value="${esc(l.business_name)}">${esc(l.business_name)}</option>`).join("")}
            </select>
            <button id="mapFocusBtn" class="btn btn-primary btn-sm" type="button">${esc(tr("map_focus_btn", "Focus"))}</button>
            <button id="mapRouteBtn" class="btn btn-teal btn-sm" type="button">${esc(tr("map_route_btn", "Nearest Route"))}</button>
            <button id="mapGeocodeBtn" class="btn btn-secondary btn-sm" type="button">${esc(tr("map_geocode_btn", "Geocode Missing"))}</button>
            <button id="mapEnqueueBtn" class="btn btn-secondary btn-sm" type="button">${esc(tr("map_enqueue_btn", "Enqueue Visible"))} (${geoLeads.length})</button>
          </div>
          <a href="/map-viewer?lang=${currentLang()}&amp;theme=${encodeURIComponent(state.theme || "light")}" target="_blank" class="btn btn-secondary btn-sm">${esc(tr("map_open_fs", "Open Fullscreen Map"))}</a>
        </div>
      </div>
      <div id="mapOfflineBanner" class="int-status-strip" style="display:none;margin-bottom:10px">
        <span>${isTr ? "Yerel harita servisine ulaşılamadı. Uygulamayı güncellediyseniz masaüstündeki güncel findix365 kısayolundan yeniden açın." : "Local map viewer could not be reached. If the app was updated, reopen from the findix365 desktop shortcut."}</span>
        <button id="mapRetryBtn" type="button" class="btn btn-teal btn-sm">${isTr ? "Yeniden Dene" : "Retry"}</button>
      </div>
      <iframe id="mapFrame" class="map-frame" src="/map-viewer?lang=${currentLang()}&amp;theme=${encodeURIComponent(state.theme || "light")}&amp;t=${Date.now()}" title="OpenFreeMap 3D Territory Viewer"></iframe>

      <div class="territory-command">
        <div class="territory-kpi-strip">
          <div class="territory-kpi"><div class="territory-kpi-lbl">${isTr ? "Konumlu Firma" : "Mapped Firms"}</div><div class="territory-kpi-val">${geoLeads.length}</div></div>
          <div class="territory-kpi sky"><div class="territory-kpi-lbl">${isTr ? "Konum Kapsama" : "Coverage"}</div><div class="territory-kpi-val">%${coveragePct}</div></div>
          <div class="territory-kpi teal"><div class="territory-kpi-lbl">${isTr ? "Sıcak Fırsat (70+)" : "Hot Leads"}</div><div class="territory-kpi-val">${hotCount}</div></div>
          <div class="territory-kpi"><div class="territory-kpi-lbl">${isTr ? "Bölgesel Ciro" : "Territory Value"}</div><div class="territory-kpi-val">${Math.round(totalVal).toLocaleString(isTr ? "tr-TR" : "en-US")} ₺</div></div>
          <div class="territory-kpi sky"><div class="territory-kpi-lbl">${isTr ? "Ort. Skor" : "Avg Score"}</div><div class="territory-kpi-val">${avgScore}</div></div>
        </div>

        <div class="territory-grid">
          <div class="card">
            <div class="card-head">
              <h3 class="card-title">${isTr ? "Şehir / Bölge Fırsat Dağılımı" : "Regional Pipeline Breakdown"}</h3>
              <span class="approval-meta">${isTr ? "Eksik konum:" : "Unlocated:"} ${unlocatedCount}</span>
            </div>
            <div class="table-wrap">
              <table class="bx-table">
                <thead><tr><th>${isTr ? "Bölge / Şehir" : "Region"}</th><th>${isTr ? "Firma" : "Firms"}</th><th>${isTr ? "Sıcak" : "Hot"}</th><th>${isTr ? "Tahmini Değer" : "Est. Value"}</th><th>${isTr ? "İşlem" : "Action"}</th></tr></thead>
                <tbody>
                  ${regionRows.map((r) => `<tr>
                    <td><strong>${esc(r.region)}</strong></td>
                    <td>${r.count}</td>
                    <td><span class="badge badge-info">${r.hot}</span></td>
                    <td>${Math.round(r.value).toLocaleString(isTr ? "tr-TR" : "en-US")} ₺</td>
                    <td><button type="button" class="btn btn-secondary btn-sm map-reg-focus" data-name="${esc(r.first.business_name)}">${isTr ? "Odaklan" : "Focus"}</button></td>
                  </tr>`).join("") || `<tr><td colspan="5">${isTr ? "Henüz konumlu kayıt yok. Sağdaki sektör kartlarıyla hızlıca Overpass Pro keşfi başlatabilirsiniz." : "No mapped records yet. Use sector cards on the right to start Overpass discovery."}</td></tr>`}
                </tbody>
              </table>
            </div>
          </div>

          <div class="card">
            <div class="card-head">
              <h3 class="card-title">${isTr ? "Sektör Hızlı Keşif (Overpass Pro)" : "Quick Sector Discovery"}</h3>
            </div>
            <p class="status-note" style="margin-bottom:8px">${isTr ? "Bir sektör seçin; Müşteri Keşfi ekranı otomatik Overpass Pro (anahtarsız, 6 işçili paralel tarama) ile açılsın." : "Pick a sector to open Discovery pre-loaded with Overpass Pro."}</p>
            <div class="sector-chip-grid">
              ${QUICK_SECTORS.map((s) => `<button type="button" class="sector-chip map-sector-jump" data-q="${esc(isTr ? s.q : s.q_en)}"><strong>${esc(isTr ? s.label : s.label_en)}</strong><span>${esc(isTr ? s.sub : s.sub_en)}</span></button>`).join("")}
            </div>
          </div>
        </div>
      </div>
    `;

    root.querySelectorAll(".map-reg-focus").forEach((btn) => {
      btn.onclick = async () => {
        const lead = geoLeads.find((l) => l.business_name === btn.dataset.name);
        if (!lead) return;
        await apiPost("/api/map/focus", { name: lead.business_name, lat: lead.lat, lng: lead.lng });
        $("mapFrame").contentWindow.location.reload();
        $("mapFrame").scrollIntoView({ behavior: "smooth", block: "center" });
      };
    });
    root.querySelectorAll(".map-sector-jump").forEach((btn) => {
      btn.onclick = () => {
        state.pendingScrapeQuery = btn.dataset.q;
        navigate("scrape");
      };
    });

    $("mapStageSel").onchange = (e) => {
      state.mapStageFilter = e.target.value;
      renderMap(root);
    };
    const mRetry = $("mapRetryBtn");
    if (mRetry) mRetry.onclick = () => renderMap(root);
    fetch("/map-viewer?lang=" + encodeURIComponent(currentLang()), { cache: "no-store" })
      .then((r) => {
        if (!r.ok && $("mapOfflineBanner")) $("mapOfflineBanner").style.display = "flex";
      })
      .catch(() => {
        if ($("mapOfflineBanner")) $("mapOfflineBanner").style.display = "flex";
      });
    $("mapFocusBtn").onclick = async () => {
      const name = $("mapFocusSel").value;
      const lead = leads.find((l) => l.business_name === name);
      if (!lead) return;
      await apiPost("/api/map/focus", { name: lead.business_name, lat: lead.lat, lng: lead.lng });
      $("mapFrame").contentWindow.location.reload();
    };
    $("mapRouteBtn").onclick = async () => {
      const res = await apiPost("/api/map/route", { names: geoLeads.map((l) => l.business_name) });
      showToast(currentLang() === "tr" ? `${res.count} durak için en kısa rota oluşturuldu (${res.total_km || 0} km).` : `Route planned across ${res.count} stops.`, "success");
      $("mapFrame").contentWindow.location.reload();
    };
    $("mapGeocodeBtn").onclick = async () => {
      await apiPost("/api/map/geocode-missing", { limit: 25 });
      showToast(currentLang() === "tr" ? "Eksik konumlar arka planda çözümleniyor." : "Background geocoding started.");
    };
    $("mapEnqueueBtn").onclick = async () => {
      const eligible = geoLeads.filter((l) => (l.email || "").trim());
      if (!eligible.length) return showToast(currentLang() === "tr" ? "E-postası olan konumlu kayıt bulunamadı." : "No geocoded leads with email found.", true);
      try {
        const res = await apiPost("/api/mail/queue/enqueue", { items: eligible });
        showToast(currentLang() === "tr" ? `${res.added_report ? res.added_report.added : eligible.length} kayıt mail kuyruğuna eklendi.` : `Enqueued ${eligible.length} mapped leads.`, "success");
        await refreshBootstrap();
      } catch (err) {
        showToast(err.message, true);
      }
    };
  }

  // ── 7. Mail Studio ──────────────────────────────────────────
  function renderMail(root) {
    const isTr = currentLang() === "tr";
    const bs = state.bootstrap;
    const prof = activeProfile();
    const tpls = bs.sector_templates || {};
    const firstKey = Object.keys(tpls)[0] || "general";
    const curTpl = tpls[firstKey] || {};
    const prefillLead = state.pendingMailLead;
    state.pendingMailLead = null;
    const initialBody = prefillLead
      ? formatTemplateBody(curTpl, prefillLead.business_name || prof.display_name || (isTr ? "Ekibimiz" : "Our Team"))
      : formatTemplateBody(curTpl, prof.display_name || (isTr ? "Ekibimiz" : "Our Team"));
    const prefillSubject = prefillLead ? `${prefillLead.business_name} - ${isTr ? "İş Birliği Teklifi" : "Partnership Inquiry"}` : "";

    root.innerHTML = `
      <div class="grid-split">
        <div class="card">
          <div class="card-head" style="flex-wrap:wrap;gap:6px">
            <h3 class="card-title">${isTr ? "E-posta Editörü" : "Mail Composer"}</h3>
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
              ${/^https?:\/\//i.test(prof.webmail_url || "") ? `<a href="${esc(prof.webmail_url)}" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-sm">${isTr ? "Roundcube'u Aç" : "Open Roundcube"}</a>` : ""}
              <span class="badge badge-info">${isTr ? "Gönderen:" : "Sender:"} ${esc(prof.smtp_email || (isTr ? "Ayarlardan tanımlayın" : "Configure in Settings"))}</span>
            </div>
          </div>

          <div class="ml-step-block">
            <div class="ml-step-head">${isTr ? "1. Şablon & Düzen" : "1. Template & Layout"}</div>
            <div class="form-grid">
              <label>${isTr ? "Sektör Şablonu" : "Sector Template"}
                <select id="mlSector">
                  ${Object.values(tpls)
                    .map((t) => `<option value="${esc(t.key)}">${esc(t.label)}</option>`)
                    .join("")}
                </select>
              </label>
              <label>${isTr ? "Düzen Formatı" : "Layout Format"}
                <select id="mlFormat">
                  ${(bs.mail_formats || []).map((f) => `<option value="${esc(f)}" ${prof.default_mail_format === f ? "selected" : ""}>${esc(f)}</option>`).join("")}
                </select>
              </label>
            </div>
          </div>

          <div class="ml-step-block">
            <div class="ml-step-head">${isTr ? "2. İçerik & Kişiselleştirme" : "2. Content & Personalization"}</div>
            <label class="full-label">${isTr ? "Konu Satırı" : "Subject Line"}<input id="mlSubject" type="text" value="${esc(prefillSubject)}" placeholder="${isTr ? "Otomatik spintax konu için boş bırakın" : "Leave blank for rotated spintax subject"}" /></label>
            ${prefillLead ? `<div class="int-status-strip" style="margin-top:8px"><span>${isTr ? "Hedef:" : "Target:"} <strong>${esc(prefillLead.business_name)}</strong> (${esc(prefillLead.email || "-")})</span><a class="sc-cell-link" href="mailto:${esc(prefillLead.email || "")}">${isTr ? "Varsayılan Maille Aç" : "Open in Mail App"}</a></div>` : ""}
            <label class="full-label" style="margin-top:8px">
              ${isTr ? "E-posta İçeriği ({business_name} ve {seçenek1|seçenek2} desteklenir)" : "Email Body ({business_name} & {option1|option2} supported)"}
              <textarea id="mlBody" rows="8">${esc(initialBody)}</textarea>
            </label>
            <div class="toolbar-row" style="margin-top:8px">
              <label class="check-line"><input id="mlLogo" type="checkbox" checked /> ${isTr ? "Logo ekle" : "Attach inline logo"}</label>
              <label class="check-line"><input id="mlPers" type="checkbox" checked /> ${isTr ? "Akıllı hitap" : "Smart greeting"}</label>
              <button id="mlSaveTplBtn" class="btn btn-secondary btn-sm" type="button">${isTr ? "Şablonu Kaydet" : "Save Template"}</button>
              <button id="mlResetTplBtn" class="btn btn-secondary btn-sm" type="button">${isTr ? "Varsayılana Dön" : "Reset Template"}</button>
            </div>
          </div>

          <div class="ml-step-block ml-step-last">
            <div class="ml-step-head">${isTr ? "3. Doğrulama, Test & Gönderim" : "3. Check, Test & Dispatch"}</div>
            <div class="toolbar-row">
              <button id="mlPreviewBtn" class="btn btn-primary btn-sm" type="button">${isTr ? "Önizlemeyi Yenile" : "Refresh Preview"}</button>
              <button id="mlSpamBtn" class="btn btn-secondary btn-sm" type="button">${isTr ? "Spam Riski Kontrolü" : "Spam Risk Check"}</button>
              <button id="mlReviseBtn" class="btn btn-secondary btn-sm" type="button">${isTr ? "Metni İyileştir" : "Polish Draft"}</button>
              <button id="mlSmtpCheckBtn" class="btn btn-secondary btn-sm" type="button">${isTr ? "SMTP Test" : "Test SMTP"}</button>
              <button id="mlTestBtn" class="btn btn-teal btn-sm" type="button">${isTr ? "Test Maili Gönder" : "Send Test Email"}</button>
              <button id="mlEnqueueAllBtn" class="btn btn-primary btn-sm" type="button">${isTr ? "Uygun Kayıtları Kuyruğa Al" : "Enqueue Eligible Leads"}</button>
            </div>
            <div id="mlDiagnostics" class="status-note" style="margin-top:8px"></div>
          </div>
        </div>

        <div class="ml-right-col">
          <div class="card">
            <div class="card-head" style="flex-wrap:wrap;gap:8px">
              <h3 class="card-title">${isTr ? "Canlı HTML Önizleme" : "Live HTML Preview"}</h3>
              <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
                <div class="segmented ml-vp-group" role="group" aria-label="${isTr ? "Önizleme genişliği" : "Preview width"}">
                  <button id="mlVpDesk" type="button" class="active">${isTr ? "Masaüstü" : "Desktop"}</button>
                  <button id="mlVpMob" type="button">${isTr ? "Mobil" : "Mobile"}</button>
                </div>
                <button id="mlDnsBtn" class="btn btn-secondary btn-sm" type="button">${isTr ? "SPF / DMARC Kontrol" : "Check SPF/DMARC"}</button>
              </div>
            </div>
            <div id="mlPreviewShell" class="ml-preview-shell">
              <div id="mlPreviewHost" class="mail-preview-host" role="region" aria-label="${isTr ? "E-posta HTML önizleme" : "Email HTML preview"}"></div>
            </div>
            <div id="mlPreviewMeta" class="status-note" style="margin-top:8px"></div>
          </div>

          <div id="mlDnsPanel" class="card ml-dns-card">
            <div class="card-head" style="flex-wrap:wrap;gap:6px">
              <h4 class="card-title" style="font-size:13.5px">${isTr ? "Alan Adı DNS & Teslim Edilebilirlik" : "Domain DNS & Deliverability"}</h4>
              <span id="mlDnsBadge" class="badge badge-muted">${isTr ? "Kontrol bekleniyor" : "Not checked yet"}</span>
            </div>
            <div id="mlDnsBody" class="ml-dns-body">
              <p class="status-note" style="margin:0">${isTr ? "Canlı MX, SPF ve DMARC kayıtlarını Cloudflare DoH ile doğrulamak için yukarıdaki 'SPF / DMARC Kontrol' butonuna basın." : "Click 'Check SPF/DMARC' above to verify live MX, SPF, and DMARC records via Cloudflare DoH."}</p>
            </div>
          </div>
        </div>
      </div>
    `;

    $("mlSector").onchange = () => {
      const t = (state.bootstrap.sector_templates || tpls)[$("mlSector").value];
      if (!t) return;
      $("mlBody").value = formatTemplateBody(t, prof.display_name || "Our Team");
      runPreview();
    };

    $("mlSaveTplBtn").onclick = async () => {
      const sec = $("mlSector").value;
      const cur = (state.bootstrap.sector_templates || tpls)[sec] || {};
      const lines = $("mlBody").value.split(/\r?\n/);
      const bullets = lines.filter((ln) => ln.trim().startsWith("- ")).map((ln) => ln.trim().slice(2).trim());
      const nonBullets = lines.filter((ln) => ln.trim() && !ln.trim().startsWith("- ")).map((ln) => ln.trim());
      const intro = nonBullets[0] || $("mlBody").value.trim();
      const closing = nonBullets.length > 1 ? nonBullets.slice(1).join("\n") : (cur.closing || "");
      try {
        const res = await apiPost("/api/templates/save", {
          sector: sec,
          title: $("mlSubject").value.trim() || cur.title || cur.label || sec,
          intro,
          bullets,
          closing,
        });
        state.bootstrap.sector_templates = res.sector_templates;
        showToast("Template saved to local overrides.", "success");
      } catch (e) {
        showToast(e.message, true);
      }
    };

    $("mlResetTplBtn").onclick = async () => {
      const sec = $("mlSector").value;
      try {
        const res = await apiPost("/api/templates/reset", { sector: sec });
        state.bootstrap.sector_templates = res.sector_templates;
        const t = (res.sector_templates || {})[sec] || res.template;
        if (t) {
          $("mlBody").value = formatTemplateBody(t, prof.display_name || "Our Team");
        }
        showToast("Template restored to default.", "success");
        runPreview();
      } catch (e) {
        showToast(e.message, true);
      }
    };

    const sanitizeEmailHtml = (rawHtml) => {
      const parser = new DOMParser();
      const doc = parser.parseFromString(String(rawHtml || ""), "text/html");
      doc.querySelectorAll("script, iframe, object, embed, link, meta[http-equiv], base, form").forEach((n) => n.remove());
      doc.querySelectorAll("*").forEach((el) => {
        [...el.attributes].forEach((attr) => {
          const name = attr.name.toLowerCase();
          const val = String(attr.value || "").trim().toLowerCase();
          if (name.startsWith("on") || ((name === "href" || name === "src" || name === "action") && (val.startsWith("javascript:") || val.startsWith("vbscript:")))) {
            el.removeAttribute(attr.name);
          }
        });
      });
      return doc.body ? doc.body.innerHTML : "";
    };

    const renderShadowEmail = (host, rawHtml, fallbackText) => {
      if (!host) return;
      const sr = host.shadowRoot || host.attachShadow({ mode: "open" });
      const cleanBody = sanitizeEmailHtml(rawHtml) || `<pre style="white-space:pre-wrap;font-family:Inter,Segoe UI,Arial,sans-serif;font-size:13.5px;line-height:1.6">${esc(fallbackText || "")}</pre>`;
      sr.innerHTML = `<style>:host{display:block;color-scheme:light;background:#ffffff;color:#1f2937;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;font-size:14px;line-height:1.65;padding:20px;box-sizing:border-box;overflow-wrap:anywhere;}img{max-width:100%;height:auto;}table{max-width:100%;border-collapse:collapse;}a{color:#0837a0;}</style><div>${cleanBody}</div>`;
    };

    const runPreview = async () => {
      const host = $("mlPreviewHost");
      const metaEl = $("mlPreviewMeta");
      if (!host) return;
      try {
        const res = await apiPost("/api/mail/preview", {
          sector: $("mlSector").value,
          mail_format: $("mlFormat").value,
          subject: $("mlSubject").value,
          body_text: $("mlBody").value,
          attach_logo: $("mlLogo").checked,
          personalize: $("mlPers").checked,
        });
        const htmlOut = (res.html || "").trim();
        renderShadowEmail(host, htmlOut, res.plain_text || "");
        $("mlDiagnostics").textContent = `${isTr ? "Önizleme konusu" : "Preview subject"}: ${res.subject}`;
        if (metaEl) metaEl.textContent = `${isTr ? "Canlı HTML hazır" : "Live HTML ready"} · ${htmlOut.length.toLocaleString()} bytes${res.personalization_note ? " · " + res.personalization_note : ""}`;
      } catch (e) {
        renderShadowEmail(host, `<p style="color:#9e4b62">${isTr ? "Önizleme yüklenemedi:" : "Preview failed:"} ${esc(e.message)}</p>`, e.message);
        if (metaEl) metaEl.textContent = e.message;
        showToast(e.message, true);
      }
    };
    let previewDebounce = null;
    const queueLivePreview = () => {
      clearTimeout(previewDebounce);
      previewDebounce = setTimeout(runPreview, 280);
    };
    $("mlPreviewBtn").onclick = runPreview;
    $("mlFormat").onchange = runPreview;
    $("mlLogo").onchange = runPreview;
    $("mlPers").onchange = runPreview;
    $("mlSubject").oninput = queueLivePreview;
    $("mlBody").oninput = queueLivePreview;
    if ($("mlVpDesk") && $("mlVpMob") && $("mlPreviewShell")) {
      $("mlVpDesk").onclick = () => {
        $("mlVpDesk").classList.add("active");
        $("mlVpMob").classList.remove("active");
        $("mlPreviewShell").classList.remove("is-mobile");
      };
      $("mlVpMob").onclick = () => {
        $("mlVpMob").classList.add("active");
        $("mlVpDesk").classList.remove("active");
        $("mlPreviewShell").classList.add("is-mobile");
      };
    }
    renderShadowEmail($("mlPreviewHost"), `<p style="color:#64748b">${isTr ? "HTML önizleme hazırlanıyor..." : "Rendering HTML preview..."}</p>`, "");

    $("mlSpamBtn").onclick = async () => {
      const res = await apiPost("/api/mail/spam-check", {
        subject: $("mlSubject").value,
        body_text: $("mlBody").value,
      });
      const a = res.analysis || {};
      $("mlDiagnostics").textContent = `Spam Risk: ${a.level || "Low"} (Safety: ${a.safety_score ?? 0}/100) — ${(a.warnings || []).join("; ") || "Clean B2B phrasing."}`;
    };

    $("mlReviseBtn").onclick = async () => {
      try {
        const res = await apiPost("/api/mail/revise", { text: $("mlBody").value });
        $("mlBody").value = res.revised_text || $("mlBody").value;
        showToast("Draft updated.");
        runPreview();
      } catch (e) {
        showToast(e.message, true);
      }
    };

    $("mlTestBtn").onclick = async () => {
      try {
        const res = await apiPost("/api/mail/send-test", {
          mail_format: $("mlFormat").value,
          attach_logo: $("mlLogo").checked,
          body_text: $("mlBody").value,
        });
        showToast(res.message || "Test email sent.", "success");
      } catch (e) {
        showToast(e.message, true);
      }
    };

    $("mlSmtpCheckBtn").onclick = async () => {
      try {
        showToast("Testing SMTP connection & authentication...");
        const res = await apiPost("/api/mail/test-connection", {});
        $("mlDiagnostics").textContent = res.message;
        showToast(res.message, "success");
      } catch (e) {
        $("mlDiagnostics").textContent = `SMTP Error: ${e.message}`;
        showToast(e.message, true);
      }
    };

    $("mlDnsBtn").onclick = async () => {
      const btn = $("mlDnsBtn");
      const badge = $("mlDnsBadge");
      const bodyEl = $("mlDnsBody");
      const targetDom = (prof.website || prof.smtp_email || "").trim();
      btn.disabled = true;
      btn.textContent = isTr ? "Sorgulanıyor..." : "Checking...";
      if (badge) { badge.className = "badge badge-info"; badge.textContent = isTr ? "DNS sorgulanıyor" : "Checking DNS"; }
      try {
        const res = await apiPost("/api/mail/health-check", { domain: targetDom });
        const d = res.dns || {};
        const checks = d.checks || [];
        if (!d.ok && !checks.length) {
          const msg = d.error || (isTr ? "Geçerli alan adı / SMTP e-postası bulunamadı. Ayarlar > Şirket veya E-posta bölümünden girin." : "No valid domain or sender email configured.");
          if (badge) { badge.className = "badge badge-danger"; badge.textContent = isTr ? "Alan adı eksik" : "Domain missing"; }
          if (bodyEl) bodyEl.innerHTML = `<p class="status-note" style="margin:0;color:#fca5a5">${esc(msg)}</p>`;
          $("mlDiagnostics").textContent = msg;
          showToast(msg, true);
          return;
        }
        const score = Number(d.score != null ? d.score : (checks.filter((c) => c.ok).length * 33));
        if (badge) {
          badge.className = `badge ${score >= 90 ? "badge-ok" : (score >= 55 ? "badge-info" : "badge-danger")}`;
          badge.textContent = `${d.domain || targetDom} · ${score}/100`;
        }
        if (bodyEl) {
          bodyEl.innerHTML = checks.map((c) => `
            <div class="ml-dns-row">
              <div class="ml-dns-row-head">
                <strong>${esc(c.name)}</strong>
                <span class="badge ${c.ok ? "badge-ok" : "badge-danger"}">${c.ok ? (isTr ? "Doğrulandı" : "OK") : (isTr ? "Eksik" : "Missing")}</span>
              </div>
              <div class="ml-dns-detail">${esc(c.detail || "")}</div>
            </div>
          `).join("");
        }
        const checksTxt = checks.map((c) => `${c.name}: ${c.ok ? "OK" : (isTr ? "Eksik" : "Missing")}`).join(" · ");
        $("mlDiagnostics").textContent = `${d.domain || targetDom} (${score}/100): ${checksTxt}`;
        showToast(isTr ? `${d.domain || targetDom} DNS kontrolü tamamlandı (${score}/100).` : `DNS check done (${score}/100).`, score >= 60 ? "success" : "info");
      } catch (e) {
        if (badge) { badge.className = "badge badge-danger"; badge.textContent = isTr ? "Hata" : "Error"; }
        if (bodyEl) bodyEl.innerHTML = `<p class="status-note" style="margin:0">${esc(e.message)}</p>`;
        showToast(e.message, true);
      } finally {
        btn.disabled = false;
        btn.textContent = isTr ? "SPF / DMARC Kontrol" : "Check SPF/DMARC";
      }
    };

    $("mlEnqueueAllBtn").onclick = async () => {
      const leads = (state.bootstrap.leads || []).filter((l) => (l.email || "").trim());
      if (!leads.length) {
        showToast("No CRM leads with email addresses found.", true);
        return;
      }
      const res = await apiPost("/api/mail/queue/enqueue", {
        items: leads,
        subject: $("mlSubject").value,
        body_text: $("mlBody").value,
        mail_format: $("mlFormat").value,
        attach_logo: $("mlLogo").checked,
        personalize: $("mlPers").checked,
      });
      state.bootstrap.queue_status = res.queue || (await apiGet("/api/mail/queue/status"));
      const rep = res.added_report || {};
      const skippedTotal = (rep.skipped_cooldown || 0) + (rep.skipped_duplicate || 0) + (rep.skipped_bounced || 0) + (rep.skipped_invalid || 0);
      showToast(`Added ${rep.added || 0} leads to outbox queue (skipped ${skippedTotal}).`);
      updateChrome();
    };

    runPreview();
  }

  // ── 8. Outbox Queue & IMAP Tracker ──────────────────────────
  function renderQueue(root) {
    const isTr = currentLang() === "tr";
    const qs = state.bootstrap.queue_status || {};
    const qCounts = qs.counts || {};
    const qCfg = qs.config || {};
    const qState = qs.state || {};
    const im = state.bootstrap.imap_status || {};
    const items = qs.items || [];

    root.innerHTML = `
      <div class="health-strip">
        <div class="health-metrics">
          <div class="health-metric-item"><strong>${qCounts.pending || 0}</strong> ${isTr ? "Kuyrukta" : "Queued"}</div>
          <div class="health-metric-item"><strong>${qCounts.sent || 0}</strong> ${isTr ? "Gönderildi" : "Sent"}</div>
          <div class="health-metric-item"><strong>${qCounts.failed || 0}</strong> ${isTr ? "Hatalı" : "Failed"}</div>
          <div class="health-metric-item"><strong>${qCounts.bounced || 0}</strong> ${isTr ? "Geri Dönen" : "Bounced"}</div>
          <div class="health-metric-item"><strong>${qCounts.sent_today || 0}/${qCfg.daily_limit || 80}</strong> ${isTr ? "Günlük Kota" : "Daily Quota"}</div>
        </div>
        <div class="toolbar-row">
          <button id="qStartAutoBtn" class="btn btn-primary btn-sm" type="button" ${qState.running ? "disabled" : ""}>${isTr ? "Oto Gönderim Başlat" : "Start Auto Drip"}</button>
          <button id="qPauseBtn" class="btn btn-secondary btn-sm" type="button" ${qState.running ? "" : "disabled"}>${isTr ? "Duraklat" : "Pause"}</button>
          <button id="qSendOneBtn" class="btn btn-teal btn-sm" type="button">${isTr ? "Sıradakini Gönder" : "Send Next One"}</button>
          <button id="qRetryBtn" class="btn btn-secondary btn-sm" type="button">${isTr ? "Hatalıları Tekrar Dene" : "Retry Failed"}</button>
          <button id="qClearBtn" class="btn btn-danger btn-sm" type="button">${isTr ? "Tamamlananları Temizle" : "Clear Completed"}</button>
        </div>
      </div>

      <div class="grid-2">
        <div class="card">
          <div class="card-head">
            <h3 class="card-title">${isTr ? "Giden E-posta Kuyruğu" : "Outbox Queue"}</h3>
            <a href="/api/mail/queue/eml" class="btn btn-secondary btn-sm">${isTr ? "Sıradaki .EML İndir" : "Download Next .EML"}</a>
          </div>
          <div class="table-wrap">
            <table class="bx-table">
              <thead><tr><th>${esc(tr("th_business", "İşletme"))}</th><th>${esc(tr("th_email", "E-posta"))}</th><th>${isTr ? "Durum" : "Status"}</th><th>${isTr ? "Detay" : "Detail"}</th></tr></thead>
              <tbody>
                ${items
                  .map(
                    (it) => `<tr>
                      <td><strong>${esc(it.business_name)}</strong></td>
                      <td>${esc(it.email)}</td>
                      <td><span class="badge">${esc(it.status)}</span></td>
                      <td class="approval-meta">${esc(it.error_msg || it.scheduled_at || "")}</td>
                    </tr>`
                  )
                  .join("") || `<tr><td colspan="4">${isTr ? "Kuyruk boş. CRM veya Mail Stüdyosundan kayıt ekleyebilirsiniz." : "Outbox queue is empty. Enqueue leads from CRM or Mail Studio."}</td></tr>`}
              </tbody>
            </table>
          </div>
        </div>

        <div class="card">
          <div class="card-head">
            <h3 class="card-title">${isTr ? "IMAP Yanıt & Geri Dönüş Takibi" : "IMAP Reply & Bounce Tracker"}</h3>
            <button id="imCheckBtn" class="btn btn-primary btn-sm" type="button">${isTr ? "Gelen Kutusunu Tara" : "Check Inbox Now"}</button>
          </div>
          <div class="kv-list">
            <div class="kv-key">${isTr ? "Son Tarama" : "Last Poll"}</div><div class="kv-val">${esc(im.last_check || (isTr ? "Henüz taranmadı" : "Never"))}</div>
            <div class="kv-key">${isTr ? "Geri Dönen (Bounce)" : "Detected Bounces"}</div><div class="kv-val">${im.bounces_marked || 0}</div>
            <div class="kv-key">${isTr ? "Bulunan Yanıtlar" : "Detected Replies"}</div><div class="kv-val">${im.replies_found || 0}</div>
            <div class="kv-key">${isTr ? "Son Durum" : "Last Summary"}</div><div class="kv-val">${esc(im.last_summary === "Idle" && isTr ? "Hazır" : (im.last_summary || (isTr ? "Hazır" : "Idle")))}</div>
          </div>
          <div class="toolbar-row" style="margin-top:12px">
            <button id="imTestBtn" class="btn btn-secondary btn-sm" type="button">${isTr ? "IMAP Bağlantı Testi" : "Test IMAP Connection"}</button>
            <button id="imToggleBtn" class="btn btn-secondary btn-sm" type="button">${im.auto_polling ? (isTr ? "Oto Taramayı Kapat" : "Disable Auto-Poll") : (isTr ? "Oto Taramayı Aç" : "Enable Auto-Poll")}</button>
          </div>
        </div>
      </div>
    `;

    $("qStartAutoBtn").onclick = async () => {
      try {
        await apiPost("/api/mail/queue/start", { mode: "auto", batch_size: 10 });
        showToast("Auto drip worker started.");
        refreshBootstrap();
      } catch (e) {
        showToast(e.message, true);
      }
    };
    $("qPauseBtn").onclick = async () => {
      await apiPost("/api/mail/queue/pause", {});
      showToast("Outbox worker paused.");
      refreshBootstrap();
    };
    $("qSendOneBtn").onclick = async () => {
      try {
        const res = await apiPost("/api/mail/queue/send-one", {});
        showToast(res.message || "Sent queued message.");
        refreshBootstrap();
      } catch (e) {
        showToast(e.message, true);
      }
    };
    $("qRetryBtn").onclick = async () => {
      await apiPost("/api/mail/queue/retry-failed", {});
      showToast("Re-queued failed deliveries.");
      refreshBootstrap();
    };
    $("qClearBtn").onclick = async () => {
      await apiPost("/api/mail/queue/clear", { only_completed: true });
      showToast("Cleared completed queue items.");
      refreshBootstrap();
    };
    $("imCheckBtn").onclick = async () => {
      try {
        const res = await apiPost("/api/imap/check-now", {});
        state.bootstrap.imap_status = res.imap_status;
        showToast("Inbox scanned.");
        updateChrome();
        renderQueue(root);
      } catch (e) {
        showToast(e.message, true);
      }
    };
    $("imTestBtn").onclick = async () => {
      try {
        const res = await apiPost("/api/imap/test", {});
        showToast(res.message || "IMAP connected.");
      } catch (e) {
        showToast(e.message, true);
      }
    };
    $("imToggleBtn").onclick = async () => {
      try {
        const res = await apiPost("/api/imap/toggle-auto", { enabled: !im.auto_polling });
        state.bootstrap.imap_status = res.imap_status;
        updateChrome();
        renderQueue(root);
      } catch (e) {
        showToast(e.message, true);
      }
    };
  }

  // ── 9. SEO, GEO & Connected Own-Website Open-Source SEO Tracker ────
  function renderSeoTrackerPanel(root) {
    const isTr = currentLang() === "tr";
    const defUrl = defaultSiteDomain();
    const s = state.lastSeoData;
    const g = state.lastGeoData;

    const loadSites = async () => {
      try {
        const res = await apiGet("/api/seo/sites");
        state.seoSites = res.sites || [];
        if (state.seoSites.length && !state.seoActiveSiteId) {
          state.seoActiveSiteId = state.seoSites[0].id;
        }
        if (state.view === "seo" && (state.seoTab || "tracker") === "tracker") renderSeoTrackerPanel(root);
      } catch (_e) {
        state.seoSites = [];
      }
    };
    if (state.seoSites === null) {
      state.seoSites = [];
      loadSites();
    }

    const sites = state.seoSites || [];
    const activeSite = sites.find((x) => x.id === state.seoActiveSiteId) || sites[0] || null;
    const auditRes = state.seoLastSiteAudit;
    const curAudit = auditRes && auditRes.audit ? auditRes.audit : null;
    const histRows = (auditRes && auditRes.history) || [];
    const fmtDelta = (dVal) => {
      const n = Number(dVal || 0);
      if (n > 0) return `<span class="badge badge-ok">+${n} Δ</span>`;
      if (n < 0) return `<span class="badge badge-danger">${n} Δ</span>`;
      return `<span class="badge badge-muted">0 Δ</span>`;
    };

    root.innerHTML = `
      <div class="card" style="margin-bottom:14px">
        <div class="card-head" style="flex-wrap:wrap;gap:8px">
          <div>
            <h3 class="card-title">${isTr ? "Kendi Web Sitem & Açık Kaynak SEO Takip Merkezi" : "Connected Own-Website & Open-Source SEO Tracker"}</h3>
            <p class="status-note" style="margin-top:2px">${isTr ? "Kendi web sitenizi bağlayın; anahtarsız açık kaynak araçlarla (HTML On-Page, Schema.org JSON-LD, Recursive Sitemap, llms.txt, SSL/TLS kalan gün, Cloudflare DoH DNS, Tranco 1M, crt.sh) denetleyip geçmiş puan değişimini takip edin." : "Connect your own websites and track historical SEO, GEO, TLS expiry, DNS, and authority scores using zero-key open-source tools."}</p>
          </div>
          <span class="badge badge-ok">${isTr ? "8 Açık Kaynak Araç" : "8 Open-Source Probes"}</span>
        </div>
        <div class="toolbar-row" style="flex-wrap:wrap">
          <input id="trkSiteUrl" type="url" value="${esc(activeProfile().website ? defaultSiteDomain() : "")}" placeholder="https://sirketiniz.com" style="flex:1;min-width:210px" />
          <input id="trkSiteLabel" type="text" placeholder="${isTr ? "Site etiketi" : "Site label"}" style="width:160px" />
          <input id="trkSiteKw" type="text" placeholder="${isTr ? "Hedef kelimeler (opsiyonel)" : "Target keywords (optional)"}" style="width:195px" />
          <button id="trkConnectBtn" class="btn btn-primary" type="button" data-tip="${isTr ? "Web sitenizi sürekli SEO takibi için izleme listesine bağlar." : "Connect website for ongoing SEO monitoring."}">${isTr ? "+ Sitemi Bağla" : "+ Connect My Website"}</button>
        </div>

        ${sites.length ? `
          <div class="table-wrap" style="margin-top:12px">
            <table class="op-table">
              <thead><tr><th>${isTr ? "Bağlı Web Sitesi" : "Connected Site"}</th><th>${isTr ? "Genel Skor" : "Overall"}</th><th>SEO / GEO</th><th>${isTr ? "Değişim" : "Delta"}</th><th>${isTr ? "Son Tarama" : "Last Audit"}</th><th>${isTr ? "İşlem" : "Actions"}</th></tr></thead>
              <tbody>
                ${sites.map((st) => `<tr>
                  <td><strong>${esc(st.label || st.domain)}</strong><br/><span class="approval-meta">${esc(st.url)}</span></td>
                  <td><strong>${st.last_overall_score || 0}/100</strong></td>
                  <td>SEO ${st.last_seo_score || 0} &middot; GEO ${st.last_geo_score || 0}</td>
                  <td>${fmtDelta(st.last_delta)}</td>
                  <td>${esc(st.last_audited_at || (isTr ? "Henüz taranmadı" : "Not audited yet"))}</td>
                  <td>
                    <div style="display:flex;gap:4px;flex-wrap:wrap">
                      <button type="button" class="btn btn-teal btn-sm trk-audit-btn" data-id="${st.id}" data-tip="${isTr ? "8 açık kaynak aracıyla canlı tarama yapar ve yeni puan kaydı oluşturur." : "Run live 8-tool open-source audit and record historical snapshot."}">${isTr ? "Şimdi Denetle" : "Run Audit"}</button>
                      <button type="button" class="btn btn-secondary btn-sm trk-hist-btn" data-id="${st.id}">${isTr ? "Geçmiş" : "History"}</button>
                      <button type="button" class="btn btn-danger btn-sm trk-del-btn" data-id="${st.id}">${isTr ? "Kaldır" : "Remove"}</button>
                    </div>
                  </td>
                </tr>`).join("")}
              </tbody>
            </table>
          </div>
        ` : `<div class="empty-box" style="margin-top:10px">${isTr ? "Henüz bağlı bir şirket web sitesi yok. Yukarıya kendi alan adınızı girip '+ Sitemi Bağla' butonuna tıklayın." : "No connected business websites yet. Enter your domain above and click '+ Connect My Website'."}</div>`}

        ${curAudit ? `
          <div style="margin-top:14px;padding-top:12px;border-top:1px solid #edf1f6">
            <div class="perf-kpi-grid">
              <div class="perf-kpi-card"><div class="perf-kpi-label">${isTr ? "Genel Sağlık" : "Overall Health"}</div><div class="perf-kpi-val">${curAudit.overall_score}/100</div><div class="perf-kpi-sub">${fmtDelta(curAudit.delta_overall)} &middot; ${curAudit.response_ms} ms</div></div>
              <div class="perf-kpi-card"><div class="perf-kpi-label">${isTr ? "Teknik SEO & Sitemap" : "On-Page SEO & Sitemap"}</div><div class="perf-kpi-val">${curAudit.seo_score}/100</div><div class="perf-kpi-sub">Sitemap: ${curAudit.sitemap_urls} URL &middot; ${curAudit.word_count} ${isTr ? "kelime" : "words"}</div></div>
              <div class="perf-kpi-card"><div class="perf-kpi-label">${isTr ? "AI / GEO Görünürlük" : "AI / GEO Readiness"}</div><div class="perf-kpi-val">${curAudit.geo_score}/100</div><div class="perf-kpi-sub">Schema: ${curAudit.schema_count} &middot; llms.txt: ${(curAudit.metrics && curAudit.metrics.has_llms_txt) ? "OK" : "-"}</div></div>
              <div class="perf-kpi-card"><div class="perf-kpi-label">${isTr ? "SSL, DNS & Otorite" : "TLS, DNS & Footprint"}</div><div class="perf-kpi-val">${curAudit.security_score}/100</div><div class="perf-kpi-sub">SSL: ${curAudit.tls_days_left != null ? curAudit.tls_days_left + (isTr ? " gün" : "d") : "-"} &middot; CT: ${curAudit.ct_subdomains}</div></div>
            </div>
            <div class="chip-list" style="margin-bottom:10px">
              ${((curAudit.metrics && curAudit.metrics.open_source_tools) || []).map((tl) => `<span class="data-chip">${esc(tl)}</span>`).join("")}
            </div>
            <div class="grid-2">
              <div class="card card-subtle">
                <h4 class="card-title" style="margin-bottom:8px">${isTr ? "Öncelikli Düzeltme Listesi" : "Prioritized Fix Checklist"} (${(curAudit.issues || []).length})</h4>
                ${(curAudit.issues || []).length ? (curAudit.issues || []).map((iss) => `<div class="approval-item"><div>${esc(isTr ? iss.tr : iss.en)}</div><span class="badge ${iss.severity === "high" ? "badge-danger" : iss.severity === "medium" ? "badge-hot" : "badge-muted"}">${esc(iss.severity.toUpperCase())}</span></div>`).join("") : `<p class="approval-meta">${isTr ? "Kritik teknik SEO eksiği tespit edilmedi." : "No critical technical SEO gaps detected."}</p>`}
              </div>
              <div class="card card-subtle">
                <h4 class="card-title" style="margin-bottom:8px">${isTr ? "Denetim Geçmişi" : "Audit History"} (${histRows.length})</h4>
                <div class="table-wrap" style="max-height:190px;overflow:auto">
                  <table class="op-table">
                    <thead><tr><th>${isTr ? "Tarih" : "Timestamp"}</th><th>${isTr ? "Genel" : "Overall"}</th><th>SEO</th><th>GEO</th><th>Δ</th></tr></thead>
                    <tbody>
                      ${histRows.map((h) => `<tr><td>${esc(h.created_at)}</td><td><strong>${h.overall_score}</strong></td><td>${h.seo_score}</td><td>${h.geo_score}</td><td>${fmtDelta(h.delta_overall)}</td></tr>`).join("")}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        ` : ""}
      </div>

      <div class="card" style="margin-bottom:14px">
        <div class="card-head"><h3 class="card-title">${isTr ? "Hızlı Tekil URL Teknik SEO & GEO Denetimi" : "Instant Single-URL Technical SEO & GEO Audit"}</h3></div>
        <div class="toolbar-row">
          <input id="seoUrlInput" type="url" value="${esc(defUrl)}" style="flex:1;min-width:260px" placeholder="https://sirket.com" />
          <button id="seoRunBtn" class="btn btn-primary" type="button" data-tip="${isTr ? "Girilen herhangi bir açık URL için anlık SEO ve AI/GEO hazırlık analizi çalıştırır." : "Run an instant technical SEO and AI/GEO inspection on any public URL."}">${isTr ? "SEO + GEO Analiz Et" : "Analyze SEO + GEO"}</button>
        </div>
      </div>
      <div class="grid-2">
        <div class="card">
          <h4 class="card-title">${isTr ? "Teknik SEO Sinyalleri" : "Technical SEO Signals"}</h4>
          ${
            s
              ? `<div class="kv-list" style="margin-top:10px">
                  <div class="kv-key">${isTr ? "Başlık" : "Title"}</div><div class="kv-val">${esc(s.title || "-")}</div>
                  <div class="kv-key">${isTr ? "Güven Skoru" : "Trust Score"}</div><div class="kv-val"><strong>${s.trust_score || 0}/100</strong></div>
                  <div class="kv-key">${isTr ? "Altyapı" : "Tech Stack"}</div><div class="kv-val">${esc((s.tech_stack || []).join(", ") || (isTr ? "Standart HTML" : "Standard HTML"))}</div>
                  <div class="kv-key">${isTr ? "Ana Başlıklar (H1)" : "Headings (H1)"}</div><div class="kv-val">${esc((s.h1 || []).slice(0, 3).join(" | ") || "-")}</div>
                  <div class="kv-key">${isTr ? "Sektör Tahmini" : "Sector Hint"}</div><div class="kv-val">${esc(s.sector || (isTr ? "Genel" : "General"))}</div>
                </div>`
              : `<p class="approval-meta">${isTr ? "Meta başlıklar, H1 yapısı, altyapı ve güven skorunu görmek için analiz başlatın." : "Run an audit to inspect meta headers, H1 structure, tech stack, and trust score."}</p>`
          }
        </div>
        <div class="card">
          <h4 class="card-title">${isTr ? "Yapay Zeka Aramaları & GEO Uyumu" : "AI Search & GEO Readiness"}</h4>
          ${
            g
              ? `<div class="kv-list" style="margin-top:10px">
                  <div class="kv-key">${isTr ? "GEO Skoru" : "GEO Score"}</div><div class="kv-val"><strong>${g.geo_score ?? 0}/100</strong> (${esc(g.grade || "-")})</div>
                  <div class="kv-key">${isTr ? "Şema Türleri" : "Schemas"}</div><div class="kv-val">${esc((g.schema_types || []).join(", ") || (isTr ? "Tespit edilmedi" : "None detected"))}</div>
                  <div class="kv-key">${isTr ? "Öneriler" : "Recommendations"}</div><div class="kv-val">${esc((g.recommendations || []).slice(0, 3).join(" | ") || (isTr ? "Temiz yapı" : "Clean structure"))}</div>
                </div>`
              : `<p class="approval-meta">${isTr ? "JSON-LD Şema, llms.txt dosyası ve yapay zeka kaynakça uyumunu ölçer." : "Evaluates JSON-LD Schema, llms.txt availability, answer density, and citation structure."}</p>`
          }
        </div>
      </div>

      <div class="card" style="margin-top:14px">
        <div class="card-head" style="flex-wrap:wrap;gap:8px">
          <div>
            <h4 class="card-title">${isTr ? "Açık Kaynak Ekosistemi ve Katkı Rehberi" : "Open-Source Ecosystem & Attribution"}</h4>
            <p class="status-note" style="margin-top:2px">${isTr ? "Findix365 analiz, harita ve SEO/GEO kontrollerinde yalnızca açık kaynaklı ve açık veri servislerinden yararlanır. Bu projeleri destekleyerek ekosisteme katkıda bulunabilirsiniz." : "Findix365 relies on genuine open-source and open-data services for mapping, discovery, and SEO/GEO checks — attribution and upstream contributions welcome."}</p>
          </div>
          <a href="https://github.com/EmirhanYAZICI/Findix365" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-sm">${isTr ? "GitHub'da Katkı Yap" : "Contribute on GitHub"}</a>
        </div>
        <div class="os-credits-grid">
          <a class="os-credit-item" href="https://openfreemap.org/" target="_blank" rel="noopener noreferrer"><strong>OpenFreeMap</strong><span>${isTr ? "Anahtarsız 3D vektör harita katmanı" : "Keyless 3D vector map tiles"}</span></a>
          <a class="os-credit-item" href="https://github.com/maplibre/maplibre-gl-js" target="_blank" rel="noopener noreferrer"><strong>MapLibre GL JS</strong><span>${isTr ? "Açık kaynak WebGL 3D harita motoru" : "Open-source WebGL 3D map renderer"}</span></a>
          <a class="os-credit-item" href="https://www.naturalearthdata.com/" target="_blank" rel="noopener noreferrer"><strong>Natural Earth</strong><span>${isTr ? "Kamu malı noktalı dünya haritası verisi" : "Public-domain dotted world map data"}</span></a>
          <a class="os-credit-item" href="https://www.openstreetmap.org/" target="_blank" rel="noopener noreferrer"><strong>OpenStreetMap &amp; Overpass</strong><span>${isTr ? "Küresel açık işletme keşfi ve konum verisi" : "Global business discovery & map data"}</span></a>
          <a class="os-credit-item" href="https://nominatim.org/" target="_blank" rel="noopener noreferrer"><strong>Nominatim</strong><span>${isTr ? "Açık adres → koordinat çözümleme" : "Open geocoding & coordinate lookup"}</span></a>
          <a class="os-credit-item" href="https://commoncrawl.org/" target="_blank" rel="noopener noreferrer"><strong>Common Crawl</strong><span>${isTr ? "Açık web dizini & referans taraması" : "Open web index & citation signals"}</span></a>
          <a class="os-credit-item" href="https://web.archive.org/" target="_blank" rel="noopener noreferrer"><strong>Wayback Machine (CDX)</strong><span>${isTr ? "Tarihsel alan adı ve arşiv geçmişi" : "Historical domain snapshots"}</span></a>
          <a class="os-credit-item" href="https://crt.sh/" target="_blank" rel="noopener noreferrer"><strong>crt.sh (CT Logs)</strong><span>${isTr ? "SSL sertifika şeffaflığı ve alt alan adları" : "Certificate transparency & subdomains"}</span></a>
          <a class="os-credit-item" href="https://tranco-list.eu/" target="_blank" rel="noopener noreferrer"><strong>Tranco Research List</strong><span>${isTr ? "Açık alan adı popülerlik sıralaması" : "Open research domain rank"}</span></a>
          <a class="os-credit-item" href="https://rdap.org/" target="_blank" rel="noopener noreferrer"><strong>RDAP Protocol</strong><span>${isTr ? "Açık WHOIS / alan adı kayıt bilgisi" : "Open domain registration lookup"}</span></a>
        </div>
      </div>
    `;

    $("trkConnectBtn").onclick = async () => {
      const u = $("trkSiteUrl").value.trim();
      if (!u) return showToast(isTr ? "Lütfen geçerli bir web sitesi adresi girin." : "Enter a valid website URL.", true);
      try {
        const res = await apiPost("/api/seo/sites", {
          url: u,
          label: $("trkSiteLabel").value.trim(),
          keywords: $("trkSiteKw").value.trim(),
        });
        state.seoSites = res.sites || [];
        if (res.site) state.seoActiveSiteId = res.site.id;
        showToast(isTr ? `${res.site ? res.site.domain : u} SEO takibine bağlandı.` : (res.message || "Website connected."), "success");
        renderSeoTrackerPanel(root);
      } catch (err) {
        showToast(err.message, true);
      }
    };
    root.querySelectorAll(".trk-audit-btn").forEach((btn) => {
      btn.onclick = async () => {
        const sid = Number(btn.dataset.id);
        try {
          showToast(isTr ? "Açık kaynak SEO, GEO, SSL ve DNS taraması çalışıyor..." : "Running open-source SEO, GEO, TLS & DNS audit...");
          const res = await apiPost("/api/seo/sites/audit", { site_id: sid });
          state.seoSites = res.sites || state.seoSites;
          state.seoActiveSiteId = sid;
          state.seoLastSiteAudit = res.result;
          showToast(res.message || (isTr ? "SEO taraması tamamlandı." : "Audit complete."), "success");
          renderSeoTrackerPanel(root);
        } catch (err) {
          showToast(err.message, true);
        }
      };
    });
    root.querySelectorAll(".trk-hist-btn").forEach((btn) => {
      btn.onclick = async () => {
        const sid = Number(btn.dataset.id);
        try {
          const res = await apiGet(`/api/seo/sites/history?site_id=${sid}`);
          const hist = res.history || [];
          state.seoActiveSiteId = sid;
          state.seoLastSiteAudit = { audit: hist[0] || null, history: hist };
          if (!hist.length) showToast(isTr ? "Bu site için henüz kayıtlı denetim yok; 'Şimdi Denetle' ile başlatın." : "No audits yet; click 'Run Audit' first.");
          renderSeoTrackerPanel(root);
        } catch (err) {
          showToast(err.message, true);
        }
      };
    });
    root.querySelectorAll(".trk-del-btn").forEach((btn) => {
      btn.onclick = async () => {
        const sid = Number(btn.dataset.id);
        try {
          const res = await apiPost("/api/seo/sites/delete", { id: sid });
          state.seoSites = res.sites || [];
          if (state.seoActiveSiteId === sid) state.seoLastSiteAudit = null;
          renderSeoTrackerPanel(root);
        } catch (err) {
          showToast(err.message, true);
        }
      };
    });

    $("seoRunBtn").onclick = async () => {
      const targetUrl = $("seoUrlInput").value.trim();
      try {
        showToast(isTr ? "SEO ve GEO denetimi çalıştırılıyor..." : "Running SEO and GEO inspection...");
        const [seoRes, geoRes] = await Promise.all([
          apiPost("/api/seo/competitor", { url: targetUrl }),
          apiPost("/api/seo/geo", { url: targetUrl }),
        ]);
        state.lastSeoData = seoRes.data;
        state.lastGeoData = geoRes.data;
        renderSeoTrackerPanel(root);
      } catch (e) {
        showToast(e.message, true);
      }
    };
  }

  function _buildGscAreaChartSvg(dates, isTr, isDark) {
    if (!dates || !dates.length) {
      return `<div class="gsc-empty-state">
        <div class="gsc-empty-icon" aria-hidden="true">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"></polyline></svg>
        </div>
        <div class="gsc-empty-title">${isTr ? "Henüz Zaman Serisi Verisi Yok" : "No Time-Series Data Yet"}</div>
        <div class="gsc-empty-sub">${isTr ? "Yukarıdan Service Account JSON / OAuth ile 'API'den Verileri Çek' butonuna basın veya Search Console'dan indirdiğiniz 'Dates.csv' / 'Tarih.csv' dosyasını yükleyin." : "Click 'Fetch Live Data' above using Service Account JSON / OAuth, or import a 'Dates.csv' export from Google Search Console."}</div>
      </div>`;
    }
    const W = 720, H = 220, padL = 44, padR = 44, padT = 16, padB = 30;
    const pW = W - padL - padR, pH = H - padT - padB;
    const maxClicks = Math.max(1, ...dates.map((d) => Number(d.clicks || 0)));
    const maxImpr = Math.max(1, ...dates.map((d) => Number(d.impressions || 0)));
    const step = dates.length > 1 ? pW / (dates.length - 1) : pW;
    const cPts = dates.map((d, i) => [padL + (dates.length > 1 ? i * step : pW / 2), padT + pH - (Number(d.clicks || 0) / maxClicks) * pH]);
    const iPts = dates.map((d, i) => [padL + (dates.length > 1 ? i * step : pW / 2), padT + pH - (Number(d.impressions || 0) / maxImpr) * pH]);
    const cLine = cPts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");
    const cArea = `${cLine} L${cPts[cPts.length - 1][0].toFixed(1)},${padT + pH} L${cPts[0][0].toFixed(1)},${padT + pH} Z`;
    const iLine = iPts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");
    const gridCol = isDark ? "rgba(255,255,255,0.06)" : "#e2eaf5";
    const axisCol = isDark ? "#94a2b4" : "#64748b";
    const grid = [0, 0.5, 1].map((f) => {
      const y = padT + pH * (1 - f);
      return `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="${gridCol}" stroke-dasharray="3 3"/>` +
        `<text x="${padL - 6}" y="${(y + 3).toFixed(1)}" text-anchor="end" font-size="10" fill="${axisCol}">${Math.round(maxClicks * f)}</text>` +
        `<text x="${W - padR + 6}" y="${(y + 3).toFixed(1)}" text-anchor="start" font-size="10" fill="${axisCol}">${Math.round(maxImpr * f)}</text>`;
    }).join("");
    const lblStep = Math.max(1, Math.ceil(dates.length / 8));
    const xLbls = dates.map((d, i) => (i % lblStep === 0 || i === dates.length - 1)
      ? `<text x="${cPts[i][0].toFixed(1)}" y="${H - 8}" text-anchor="middle" font-size="9.5" fill="${axisCol}">${esc(String(d.key).slice(5))}</text>` : ""
    ).join("");
    const dots = dates.map((d, i) => `<circle cx="${cPts[i][0].toFixed(1)}" cy="${cPts[i][1].toFixed(1)}" r="2.8" fill="#15c0ff"><title>${esc(d.key)} · ${d.clicks} ${isTr ? "tıklama" : "clicks"} · ${d.impressions} ${isTr ? "gösterim" : "impr."} · TO %${d.ctr}</title></circle>`).join("");
    return `<svg class="gsc-chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Search Console clicks and impressions">
      <defs>
        <linearGradient id="gscAreaGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#0166f7" stop-opacity="0.38"/>
          <stop offset="100%" stop-color="#15c0ff" stop-opacity="0.02"/>
        </linearGradient>
      </defs>
      ${grid}
      <path d="${cArea}" fill="url(#gscAreaGrad)"/>
      <path d="${iLine}" fill="none" stroke="${isDark ? "#bac6ea" : "#64748b"}" stroke-width="1.6" stroke-dasharray="4 3"/>
      <path d="${cLine}" fill="none" stroke="#0166f7" stroke-width="2.2"/>
      ${dots}
      ${xLbls}
    </svg>
    <div class="db-chart-legend" style="margin-top:6px">
      <span><span class="db-leg-swatch" style="background:#0166f7"></span>${isTr ? "Tıklamalar (Sol Eksen)" : "Clicks (Left Axis)"}</span>
      <span><span class="db-leg-swatch" style="background:${isDark ? "#bac6ea" : "#64748b"}"></span>${isTr ? "Gösterimler (Sağ Eksen)" : "Impressions (Right Axis)"}</span>
    </div>`;
  }

  function _buildTrendLineSvg(series, isTr, isDark) {
    if (!series || !series.length) return `<div class="empty-box">${isTr ? "Google Trends eğrisi şu an alınamadı (hız sınırı veya yetersiz arama verisi); önerilen anahtar kelimeler aşağıda listelendi." : "Google Trends curve unavailable right now (rate-limit or low volume); live keyword ideas are listed below."}</div>`;
    const W = 720, H = 190, padL = 34, padR = 32, padT = 16, padB = 28;
    const pW = W - padL - padR, pH = H - padT - padB;
    const step = series.length > 1 ? pW / (series.length - 1) : pW;
    const pts = series.map((p, i) => [padL + (series.length > 1 ? i * step : pW / 2), padT + pH - (Math.max(0, Math.min(100, Number(p.score || 0))) / 100) * pH]);
    const lineD = pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");
    const areaD = `${lineD} L${pts[pts.length - 1][0].toFixed(1)},${padT + pH} L${pts[0][0].toFixed(1)},${padT + pH} Z`;
    const gridCol = isDark ? "rgba(255,255,255,0.06)" : "#e2eaf5";
    const axisCol = isDark ? "#94a2b4" : "#64748b";
    const grid = [0, 50, 100].map((v) => {
      const y = padT + pH * (1 - v / 100);
      return `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="${gridCol}" stroke-dasharray="3 3"/>` +
        `<text x="${padL - 6}" y="${(y + 3).toFixed(1)}" text-anchor="end" font-size="10" fill="${axisCol}">${v}</text>`;
    }).join("");
    const xStep = Math.max(1, Math.ceil(series.length / 8));
    const xLbls = series.map((p, i) => (i % xStep === 0 || i === series.length - 1)
      ? `<text x="${pts[i][0].toFixed(1)}" y="${H - 8}" text-anchor="middle" font-size="9.5" fill="${axisCol}">${esc(String(p.date).slice(0, 7))}</text>` : ""
    ).join("");
    const dots = series.map((p, i) => `<circle cx="${pts[i][0].toFixed(1)}" cy="${pts[i][1].toFixed(1)}" r="2.8" fill="#15c0ff"><title>${esc(p.date)}: ${p.score}/100</title></circle>`).join("");
    return `<svg class="kw-trend-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="12-month Google Trends curve">
      <defs>
        <linearGradient id="kwAreaGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#0b9fff" stop-opacity="0.35"/>
          <stop offset="100%" stop-color="#0166f7" stop-opacity="0.02"/>
        </linearGradient>
      </defs>
      ${grid}
      <path d="${areaD}" fill="url(#kwAreaGrad)"/>
      <path d="${lineD}" fill="none" stroke="#0b9fff" stroke-width="2.2"/>
      ${dots}
      ${xLbls}
    </svg>`;
  }

  function renderSeoGscPanel(root) {
    const isTr = currentLang() === "tr";
    const isDark = state.theme === "dark";
    const loadGsc = async (propUrl = "") => {
      try {
        state.gscData = await apiGet(`/api/gsc/summary${propUrl ? `?property_url=${encodeURIComponent(propUrl)}` : ""}`);
        if (state.view === "seo" && state.seoTab === "gsc") renderSeoGscPanel(root);
      } catch (e) {
        showToast(e.message, true);
      }
    };
    if (!state.gscData) {
      state.gscData = { properties: [], active_property: "", config: {}, summary: { clicks: 0, impressions: 0, avg_ctr: 0, avg_position: 0, last_import: "" }, dates: [], queries: [], pages: [], countries: [], devices: [] };
      loadGsc();
    }
    const g = state.gscData;
    const cfg = g.config || {};
    const sm = g.summary || {};
    const dim = state.gscDim || "queries";
    const dimMap = {
      queries: { label: isTr ? "Sorgular" : "Queries", rows: g.queries || [] },
      pages: { label: isTr ? "Sayfalar" : "Pages", rows: g.pages || [] },
      countries: { label: isTr ? "Ülkeler" : "Countries", rows: g.countries || [] },
      devices: { label: isTr ? "Cihazlar" : "Devices", rows: g.devices || [] },
    };
    const activeRows = (dimMap[dim] && dimMap[dim].rows) || [];
    const qFilt = (state.gscSearch || "").trim().toLowerCase();
    const shownRows = qFilt ? activeRows.filter((r) => String(r.key || "").toLowerCase().includes(qFilt)) : activeRows;

    const gMode = state.gscAuthMode || cfg.auth_mode || "service_account";
    const isConnected = Boolean(cfg.has_service_account || cfg.has_refresh_token || cfg.has_token || (sm.row_count && sm.row_count > 0));
    const statusText = cfg.has_service_account
      ? (isTr ? `Service Account Hazır (${cfg.service_account_email})` : `Service Account Ready (${cfg.service_account_email})`)
      : cfg.has_refresh_token
        ? (isTr ? "OAuth Refresh Kayıtlı" : "OAuth Refresh Saved")
        : (sm.row_count > 0 ? (isTr ? `${sm.row_count} Satır Aktif` : `${sm.row_count} Rows Loaded`) : (isTr ? "Bağlantı Bekleniyor" : "Awaiting Setup"));

    root.innerHTML = `
      <div class="card gsc-main-card" style="margin-bottom:16px">
        <div class="card-head gsc-head-bar">
          <div>
            <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
              <h3 class="card-title gsc-section-title">${isTr ? "Google Search Console Bağlantısı & Veri Aktarımı" : "Google Search Console Connection & Import"}</h3>
              <span class="badge ${isConnected ? "badge-ok" : "badge-info"} gsc-status-pill">${esc(statusText)}</span>
            </div>
            <p class="gsc-lead-desc">${isTr ? "Google resmi ücretsiz Search Console API'sini kalıcı Service Account JSON veya OAuth 2.0 ile bağlayın ya da indirdiğiniz CSV raporlarını tek tıkla aktarın." : "Connect Google's free official Search Console API via permanent Service Account JSON or OAuth 2.0, or import exported CSV reports."}</p>
          </div>
          ${g.active_property ? `<a class="btn btn-secondary btn-sm" href="/api/gsc/export.csv?property_url=${encodeURIComponent(g.active_property)}">${isTr ? "CSV Dışa Aktar" : "Export CSV"}</a>` : ""}
        </div>

        <div class="gsc-steps-grid">
          <div class="gsc-step-box">
            <div class="gsc-step-num">${isTr ? "ADIM 01 · GOOGLE CLOUD" : "STEP 01 · GOOGLE CLOUD"}</div>
            <div class="gsc-step-txt">${isTr ? "Google Cloud Console'da ücretsiz bir proje açıp <strong>Google Search Console API</strong> servisini etkinleştirin." : "Enable <strong>Google Search Console API</strong> inside a free Google Cloud Console project."}</div>
          </div>
          <div class="gsc-step-box">
            <div class="gsc-step-num">${isTr ? "ADIM 02 · KALICI ANAHTAR" : "STEP 02 · PERMANENT KEY"}</div>
            <div class="gsc-step-txt">${isTr ? "<strong>Service Account</strong> oluşturup JSON anahtarını indirin (süresi dolmaz, saatlik yenileme gerekmez)." : "Create a <strong>Service Account</strong> and download its JSON key (permanent, never expires hourly)."}</div>
          </div>
          <div class="gsc-step-box">
            <div class="gsc-step-num">${isTr ? "ADIM 03 · YETKİ VEYA CSV" : "STEP 03 · GRANT ACCESS OR CSV"}</div>
            <div class="gsc-step-txt">${isTr ? "JSON'daki <code>client_email</code> adresini Search Console &rarr; <strong>Kullanıcılar ve izinler</strong> kısmına ekleyin veya doğrudan CSV yükleyin." : "Add <code>client_email</code> in Search Console &rarr; <strong>Users and permissions</strong>, or upload CSV exports directly."}</div>
          </div>
        </div>

        <div class="gsc-config-grid">
          <label class="gsc-field">
            <span class="gsc-field-lbl">${isTr ? "Search Console Mülkü (Property URL)" : "Property URL"}</span>
            <input id="gscPropInput" type="text" value="${esc(cfg.property_url || g.active_property || "")}" placeholder="sc-domain:sirketiniz.com veya https://sirketiniz.com/" />
          </label>
          <label class="gsc-field">
            <span class="gsc-field-lbl">${isTr ? "Kimlik Doğrulama Yöntemi" : "Authentication Method"}</span>
            <select id="gscAuthModeSel">
              <option value="service_account" ${gMode === "service_account" ? "selected" : ""}>${isTr ? "Service Account JSON (Kalıcı / Önerilen)" : "Service Account JSON (Permanent / Recommended)"}</option>
              <option value="oauth_refresh" ${gMode === "oauth_refresh" ? "selected" : ""}>${isTr ? "OAuth 2.0 Refresh Token (Kalıcı)" : "OAuth 2.0 Refresh Token (Permanent)"}</option>
              <option value="bearer" ${gMode === "bearer" ? "selected" : ""}>${isTr ? "OAuth 2.0 Access Token (1 Saatlik)" : "OAuth 2.0 Access Token (1h Bearer)"}</option>
            </select>
          </label>
          <label class="gsc-field">
            <span class="gsc-field-lbl">${isTr ? "Tarih Aralığı" : "Date Range"}</span>
            <select id="gscDaysSel">
              <option value="7">7 ${isTr ? "Gün" : "Days"}</option>
              <option value="28" selected>28 ${isTr ? "Gün" : "Days"}</option>
              <option value="90">90 ${isTr ? "Gün" : "Days"}</option>
              <option value="180">180 ${isTr ? "Gün" : "Days"}</option>
            </select>
          </label>
        </div>

        ${gMode === "service_account" ? `
          <div class="gsc-cred-row">
            <label class="gsc-field">
              <span class="gsc-field-lbl">${isTr ? "Google Service Account JSON Anahtarı" : "Google Service Account JSON Key"}</span>
              <textarea id="gscSaJsonInput" rows="3" class="gsc-mono-area" placeholder='${cfg.has_service_account ? (isTr ? `Kayıtlı (${cfg.service_account_email}) — değiştirmek için yeni JSON yapıştırın` : `Saved (${cfg.service_account_email}) — paste new JSON to replace`) : `{"type":"service_account","client_email":"search-bot@proje.iam.gserviceaccount.com","private_key":"-----BEGIN PRIVATE KEY-----..."}`}'></textarea>
            </label>
          </div>
        ` : gMode === "oauth_refresh" ? `
          <div class="gsc-config-grid" style="margin-top:12px">
            <label class="gsc-field"><span class="gsc-field-lbl">Client ID</span><input id="gscClientIdInput" type="text" value="${esc(cfg.client_id || "")}" placeholder="123456-abc.apps.googleusercontent.com" autocomplete="off" /></label>
            <label class="gsc-field"><span class="gsc-field-lbl">Client Secret</span><input id="gscClientSecInput" type="password" value="" placeholder="${cfg.has_client_secret ? (isTr ? "Kayıtlı (••••)" : "Saved (••••)") : "GOCSPX-..."}" autocomplete="off" /></label>
            <label class="gsc-field"><span class="gsc-field-lbl">Refresh Token</span><input id="gscRefreshInput" type="password" value="" placeholder="${cfg.has_refresh_token ? (isTr ? "Kayıtlı (••••)" : "Saved (••••)") : "1//0g..."}" autocomplete="off" /></label>
          </div>
        ` : `
          <div class="gsc-cred-row">
            <label class="gsc-field">
              <span class="gsc-field-lbl">${isTr ? "OAuth 2.0 Access Token (webmasters.readonly)" : "OAuth 2.0 Access Token"}</span>
              <input id="gscTokenInput" type="password" value="" placeholder="${cfg.has_token ? (isTr ? `Kayıtlı (${cfg.token_hint}) — yenilemek için girin` : `Saved (${cfg.token_hint}) — enter to replace`) : "ya29.a0..."}" autocomplete="off" />
            </label>
          </div>
        `}

        <div class="gsc-action-bar">
          <button id="gscSaveBtn" type="button" class="btn btn-secondary">${isTr ? "Ayarları Kaydet" : "Save Config"}</button>
          <button id="gscFetchBtn" type="button" class="btn btn-primary">${isTr ? "API'den Verileri Çek" : "Fetch Live Data"}</button>
          <label class="btn btn-secondary" style="cursor:pointer;margin:0">
            ${isTr ? "GSC CSV Dosyası Yükle" : "Import GSC CSV"}
            <input id="gscCsvFile" type="file" accept=".csv,.tsv,.txt" hidden />
          </label>
          ${g.properties.length > 1 ? `<select id="gscPropSwitch" class="gsc-prop-switch">${g.properties.map((p) => `<option value="${esc(p)}" ${p === g.active_property ? "selected" : ""}>${esc(p)}</option>`).join("")}</select>` : ""}
        </div>
      </div>

      <div class="db-kpi-grid" style="margin-bottom:16px">
        <div class="vz-kpi-card"><div><div class="vz-kpi-lbl">${isTr ? "Toplam Tıklama" : "Total Clicks"}</div><div class="vz-kpi-val">${Number(sm.clicks || 0).toLocaleString(isTr ? "tr-TR" : "en-US")}</div><div class="vz-kpi-meta">${esc(g.active_property || (isTr ? "Mülk seçilmedi" : "No property"))}</div></div><span class="vz-kpi-circle c-indigo"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/></svg></span></div>
        <div class="vz-kpi-card"><div><div class="vz-kpi-lbl">${isTr ? "Toplam Gösterim" : "Total Impressions"}</div><div class="vz-kpi-val">${Number(sm.impressions || 0).toLocaleString(isTr ? "tr-TR" : "en-US")}</div><div class="vz-kpi-meta">${sm.row_count || 0} ${isTr ? "kayıtlı satır" : "saved rows"}</div></div><span class="vz-kpi-circle c-cyan"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg></span></div>
        <div class="vz-kpi-card"><div><div class="vz-kpi-lbl">${isTr ? "Ortalama TO (CTR)" : "Avg. CTR"}</div><div class="vz-kpi-val">%${Number(sm.avg_ctr || 0).toFixed(2)}</div><div class="vz-kpi-meta">${isTr ? "organik tıklama oranı" : "organic click-through"}</div></div><span class="vz-kpi-circle c-violet"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="22 7 13.5 15.5 8.5 10.5 2 17"/><polyline points="16 7 22 7 22 13"/></svg></span></div>
        <div class="vz-kpi-card"><div><div class="vz-kpi-lbl">${isTr ? "Ortalama Konum" : "Avg. Position"}</div><div class="vz-kpi-val">${Number(sm.avg_position || 0).toFixed(1)}</div><div class="vz-kpi-meta">${sm.last_import ? esc(sm.last_import.slice(0, 16)) : (isTr ? "Veri bekleniyor" : "Pending sync")}</div></div><span class="vz-kpi-circle c-steel"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg></span></div>
      </div>

      <div class="card" style="margin-bottom:16px">
        <div class="card-head"><h3 class="card-title gsc-section-title">${isTr ? "Tıklamalar & Gösterimler Grafiği" : "Clicks & Impressions Over Time"}</h3></div>
        ${_buildGscAreaChartSvg(g.dates || [], isTr, isDark)}
      </div>

      <div class="card">
        <div class="card-head gsc-table-toolbar">
          <div class="gsc-dim-tabs">
            ${Object.entries(dimMap).map(([dk, dv]) => `<button type="button" class="gsc-dim-btn ${dim === dk ? "active" : ""}" data-gscdim="${dk}">${esc(dv.label)} <span class="gsc-dim-cnt">${dv.rows.length}</span></button>`).join("")}
          </div>
          <input id="gscSearchInp" class="gsc-filter-inp" type="search" value="${esc(state.gscSearch || "")}" placeholder="${isTr ? "Tabloda filtrele..." : "Filter table..."}" />
        </div>
        <div class="table-wrap">
          <table class="op-table gsc-data-table">
            <thead><tr><th>${esc(dimMap[dim].label)}</th><th>${isTr ? "Tıklama" : "Clicks"}</th><th>${isTr ? "Gösterim" : "Impressions"}</th><th>TO / CTR</th><th>${isTr ? "Konum" : "Position"}</th></tr></thead>
            <tbody>
              ${shownRows.length
                ? shownRows.map((r) => `<tr><td><strong>${esc(r.key)}</strong></td><td style="font-variant-numeric:tabular-nums">${r.clicks}</td><td style="font-variant-numeric:tabular-nums">${r.impressions}</td><td style="font-variant-numeric:tabular-nums">%${Number(r.ctr || 0).toFixed(2)}</td><td style="font-variant-numeric:tabular-nums">${Number(r.position || 0).toFixed(1)}</td></tr>`).join("")
                : `<tr><td colspan="5" class="gsc-empty-cell">${isTr ? "Henüz tablo verisi yok. Yukarıdan Search Console API ile çekin veya CSV raporunu yükleyin." : "No table rows yet. Fetch from Search Console API or import a CSV report above."}</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>
    `;

    const collectGscPayload = () => ({
      property_url: $("gscPropInput").value.trim(),
      auth_mode: $("gscAuthModeSel").value,
      service_account_json: $("gscSaJsonInput") ? $("gscSaJsonInput").value.trim() : "",
      client_id: $("gscClientIdInput") ? $("gscClientIdInput").value.trim() : "",
      client_secret: $("gscClientSecInput") ? $("gscClientSecInput").value.trim() : "",
      refresh_token: $("gscRefreshInput") ? $("gscRefreshInput").value.trim() : "",
      access_token: $("gscTokenInput") ? $("gscTokenInput").value.trim() : "",
    });
    $("gscAuthModeSel").onchange = (ev) => {
      state.gscAuthMode = ev.target.value;
      renderSeoGscPanel(root);
    };
    $("gscSaveBtn").onclick = async () => {
      try {
        const res = await apiPost("/api/gsc/config", collectGscPayload());
        state.gscData.config = res.config;
        showToast(isTr ? "Search Console ayarları yerel olarak kaydedildi." : res.message, "success");
        renderSeoGscPanel(root);
      } catch (e) { showToast(e.message, true); }
    };
    $("gscFetchBtn").onclick = async () => {
      const btn = $("gscFetchBtn");
      btn.disabled = true;
      try {
        const res = await apiPost("/api/gsc/fetch", {
          ...collectGscPayload(),
          days: Number($("gscDaysSel").value || 28),
        });
        state.gscData = res.summary;
        showToast(res.message || "OK", "success");
        renderSeoGscPanel(root);
      } catch (e) {
        showToast(e.message, true);
      } finally { btn.disabled = false; }
    };
    $("gscCsvFile").onchange = async (ev) => {
      const file = ev.target.files && ev.target.files[0];
      if (!file) return;
      try {
        const text = await file.text();
        const res = await apiPost("/api/gsc/import-csv", {
          property_url: $("gscPropInput").value.trim() || "imported-site",
          filename: file.name,
          raw_csv: text,
        });
        state.gscData = res.summary;
        showToast(res.message || "CSV imported.", "success");
        renderSeoGscPanel(root);
      } catch (e) { showToast(e.message, true); }
    };
    if ($("gscPropSwitch")) $("gscPropSwitch").onchange = (ev) => loadGsc(ev.target.value);
    root.querySelectorAll("[data-gscdim]").forEach((b) => {
      b.onclick = () => { state.gscDim = b.dataset.gscdim; renderSeoGscPanel(root); };
    });
    $("gscSearchInp").oninput = (ev) => {
      state.gscSearch = ev.target.value;
      const tbody = root.querySelector(".op-table tbody");
      const f = state.gscSearch.trim().toLowerCase();
      const rows = f ? activeRows.filter((r) => String(r.key || "").toLowerCase().includes(f)) : activeRows;
      if (tbody) tbody.innerHTML = rows.length
        ? rows.map((r) => `<tr><td><strong>${esc(r.key)}</strong></td><td style="font-variant-numeric:tabular-nums">${r.clicks}</td><td style="font-variant-numeric:tabular-nums">${r.impressions}</td><td style="font-variant-numeric:tabular-nums">%${Number(r.ctr || 0).toFixed(2)}</td><td style="font-variant-numeric:tabular-nums">${Number(r.position || 0).toFixed(1)}</td></tr>`).join("")
        : `<tr><td colspan="5">${isTr ? "Eşleşen kayıt yok." : "No matching rows."}</td></tr>`;
    };
  }

  function renderSeoKeywordPanel(root) {
    const isTr = currentLang() === "tr";
    const isDark = state.theme === "dark";
    const loadPlans = async () => {
      try {
        const res = await apiGet("/api/keywords/plans");
        state.kwPlans = res.plans || [];
        if (!state.kwActive && state.kwPlans.length) state.kwActive = state.kwPlans[0];
        if (state.view === "seo" && state.seoTab === "keywords") renderSeoKeywordPanel(root);
      } catch (_e) { state.kwPlans = []; }
    };
    if (!state.kwPlans) {
      state.kwPlans = [];
      loadPlans();
    }
    const cur = state.kwActive || null;
    const kws = (cur && cur.keywords) || [];
    const intentFilt = state.kwIntentFilter || "all";
    const shownKws = intentFilt === "all" ? kws : kws.filter((k) => k.intent === intentFilt);
    const cnt = (cur && cur.counts) || { total: 0, transactional: 0, commercial: 0, informational: 0 };
    const tot = Math.max(1, cnt.total || 0);
    const trendLbl = {
      rising: isTr ? "Yükselişte" : "Rising",
      steady: isTr ? "Durağan" : "Steady",
      falling: isTr ? "Düşüşte" : "Falling",
      rate_limited: isTr ? "Trends hız sınırı (429)" : "Trends rate limited (429)",
      unavailable: isTr ? "Trends geçici kapalı" : "Trends unavailable",
      no_data: isTr ? "Yeterli trend verisi yok" : "Insufficient trend data",
    };
    const intentTr = (it) => it === "transactional" ? (isTr ? "Satın Alma / İşlemsel" : "Transactional") : (it === "commercial" ? (isTr ? "Ticari Kıyas" : "Commercial") : (isTr ? "Bilgi Arama" : "Informational"));

    root.innerHTML = `
      <div class="card" style="margin-bottom:14px">
        <div class="card-head" style="flex-wrap:wrap;gap:8px">
          <div>
            <h3 class="card-title">${isTr ? "Gelişmiş SEO Anahtar Kelime & Trend Planlayıcı" : "Advanced SEO Keyword & Trend Planner"}</h3>
            <p class="status-note" style="margin-top:2px">${isTr ? "Gerçek Google Autocomplete sorgu genişletme + Google Trends 12 aylık ilgi eğrisi + arama niyeti sınıflandırması (sahte arama hacmi üretilmez)." : "Real Google Suggest expansion + 12-month Google Trends curve + intent classification (no fabricated volumes)."}</p>
          </div>
          ${cur && cur.id ? `<a class="btn btn-secondary btn-sm" href="/api/keywords/export.csv?plan_id=${cur.id}">${isTr ? "CSV İndir" : "Export CSV"}</a>` : ""}
        </div>
        <div class="toolbar-row" style="flex-wrap:wrap">
          <input id="kwSeedInp" type="text" value="${esc(cur ? cur.seed : "")}" placeholder="${isTr ? "Örn. endüstriyel havalandırma, cnc işleme..." : "e.g. modular office, industrial hvac..."}" style="flex:1;min-width:240px" />
          <select id="kwRegionSel">
            <option value="TR:tr">${isTr ? "Türkiye (TR)" : "Turkey (TR)"}</option>
            <option value="US:en">United States (EN)</option>
            <option value="DE:de">Germany (DE)</option>
            <option value="GB:en">United Kingdom (EN)</option>
            <option value="FR:fr">France (FR)</option>
            <option value="AE:en">UAE (EN)</option>
          </select>
          <button id="kwRunBtn" type="button" class="btn btn-primary">${isTr ? "Fikir & Trend Ara" : "Find Ideas & Trends"}</button>
        </div>
      </div>

      ${cur ? `
        <div class="grid-2" style="margin-bottom:14px">
          <div class="card">
            <div class="card-head">
              <h4 class="card-title">${isTr ? `12 Aylık Trend Eğrisi: "${esc(cur.seed)}"` : `12-Month Trend Curve: "${esc(cur.seed)}"`}</h4>
              <span class="badge badge-info">${esc(trendLbl[cur.trend_status] || cur.trend_status || "-")}</span>
            </div>
            ${_buildTrendLineSvg(cur.trend_series || [], isTr, isDark)}
            ${(cur.rising_queries || []).length ? `<div class="chip-list" style="margin-top:8px">${cur.rising_queries.map((rq) => `<span class="data-chip">↑ ${esc(rq.query)} (${esc(rq.growth)})</span>`).join("")}</div>` : ""}
          </div>
          <div class="card">
            <h4 class="card-title">${isTr ? "Arama Niyeti Dağılımı" : "Search Intent Mix"} (${cnt.total || 0})</h4>
            <div class="kw-intent-bar">
              <div style="width:${((cnt.transactional || 0) / tot * 100).toFixed(1)}%;background:#0166f7"></div>
              <div style="width:${((cnt.commercial || 0) / tot * 100).toFixed(1)}%;background:#15c0ff"></div>
              <div style="width:${((cnt.informational || 0) / tot * 100).toFixed(1)}%;background:#94a3b8"></div>
            </div>
            <div class="kv-list">
              <div class="kv-key">${intentTr("transactional")}</div><div class="kv-val"><strong>${cnt.transactional || 0}</strong></div>
              <div class="kv-key">${intentTr("commercial")}</div><div class="kv-val"><strong>${cnt.commercial || 0}</strong></div>
              <div class="kv-key">${intentTr("informational")}</div><div class="kv-val"><strong>${cnt.informational || 0}</strong></div>
            </div>
            <div class="approval-meta" style="margin-top:10px">${isTr ? "Not: Google Trends göreli ilgi (0-100) gösterir; kesin aylık hacim yerine gerçek öneri ve yükseliş verisi kullanılır." : "Note: Google Trends reports relative interest (0-100) alongside real Suggest & rising queries."}</div>
          </div>
        </div>

        <div class="card" style="margin-bottom:14px">
          <div class="card-head" style="flex-wrap:wrap;gap:8px">
            <h4 class="card-title">${isTr ? "Anahtar Kelime Fikirleri & İçerik Planı" : "Keyword Ideas & Content Plan"}</h4>
            <div class="gsc-dim-tabs">
              <button type="button" class="gsc-dim-btn ${intentFilt === "all" ? "active" : ""}" data-kwint="all">${isTr ? "Tümü" : "All"} (${cnt.total || 0})</button>
              <button type="button" class="gsc-dim-btn ${intentFilt === "transactional" ? "active" : ""}" data-kwint="transactional">${intentTr("transactional")}</button>
              <button type="button" class="gsc-dim-btn ${intentFilt === "commercial" ? "active" : ""}" data-kwint="commercial">${intentTr("commercial")}</button>
              <button type="button" class="gsc-dim-btn ${intentFilt === "informational" ? "active" : ""}" data-kwint="informational">${intentTr("informational")}</button>
            </div>
          </div>
          <div class="table-wrap" style="max-height:380px;overflow:auto">
            <table class="op-table">
              <thead><tr><th>${isTr ? "Anahtar Kelime" : "Keyword"}</th><th>${isTr ? "Niyet" : "Intent"}</th><th>${isTr ? "Tür" : "Type"}</th><th>${isTr ? "Kaynak" : "Source"}</th><th>${isTr ? "İçerik Önerisi" : "Content Angle"}</th></tr></thead>
              <tbody>
                ${shownKws.map((k) => `<tr><td><strong>${esc(k.keyword)}</strong></td><td><span class="intent-pill ${esc(k.intent)}">${esc(intentTr(k.intent))}</span></td><td>${k.tail === "long" ? (isTr ? "Uzun Kuyruk" : "Long-Tail") : (isTr ? "Kısa" : "Head")}</td><td class="approval-meta">${esc(k.source)}</td><td>${esc(k.content_angle)}</td></tr>`).join("")}
              </tbody>
            </table>
          </div>
        </div>
      ` : `<div class="empty-box" style="margin-bottom:14px">${isTr ? "Yukarıya bir ana kelime yazıp 'Fikir & Trend Ara' butonuna tıklayarak gerçek Google önerileri ve 12 aylık trend eğrisi oluşturun." : "Enter a seed keyword above and click 'Find Ideas & Trends' to generate real suggestions and 12-month trend data."}</div>`}

      ${(state.kwPlans || []).length ? `
        <div class="card">
          <h4 class="card-title" style="margin-bottom:8px">${isTr ? "Kayıtlı Kelime Planları" : "Saved Keyword Plans"}</h4>
          <div class="table-wrap">
            <table class="op-table">
              <thead><tr><th>${isTr ? "Ana Kelime" : "Seed"}</th><th>${isTr ? "Bölge" : "Region"}</th><th>${isTr ? "Fikir" : "Ideas"}</th><th>${isTr ? "Trend" : "Trend"}</th><th>${isTr ? "Tarih" : "Created"}</th><th></th></tr></thead>
              <tbody>
                ${state.kwPlans.map((p) => `<tr><td><strong>${esc(p.seed)}</strong></td><td>${esc(p.country)}/${esc(p.lang)}</td><td>${(p.counts && p.counts.total) || 0}</td><td>${esc(trendLbl[p.trend_status] || p.trend_status || "-")}</td><td>${esc(p.created_at)}</td><td><button type="button" class="btn btn-secondary btn-sm kw-load-btn" data-id="${p.id}">${isTr ? "Aç" : "Open"}</button> <button type="button" class="btn btn-danger btn-sm kw-del-btn" data-id="${p.id}">${isTr ? "Sil" : "Delete"}</button></td></tr>`).join("")}
              </tbody>
            </table>
          </div>
        </div>
      ` : ""}
    `;

    $("kwRunBtn").onclick = async () => {
      const seed = $("kwSeedInp").value.trim();
      if (!seed) return showToast(isTr ? "Lütfen bir anahtar kelime girin." : "Enter a seed keyword.", true);
      const [cc, ll] = ($("kwRegionSel").value || "TR:tr").split(":");
      const btn = $("kwRunBtn");
      btn.disabled = true;
      showToast(isTr ? "Google Suggest ve Trends verisi taranıyor..." : "Fetching Google Suggest & Trends...");
      try {
        const res = await apiPost("/api/keywords/research", { seed, country: cc, lang: ll, include_trends: true });
        state.kwActive = { ...res, id: res.plan_id };
        state.kwPlans = res.plans || state.kwPlans;
        state.kwIntentFilter = "all";
        showToast(isTr ? `${res.counts.total} gerçek anahtar kelime fikri bulundu.` : `Found ${res.counts.total} real keyword ideas.`, "success");
        renderSeoKeywordPanel(root);
      } catch (e) {
        showToast(e.message, true);
      } finally { btn.disabled = false; }
    };
    root.querySelectorAll("[data-kwint]").forEach((b) => {
      b.onclick = () => { state.kwIntentFilter = b.dataset.kwint; renderSeoKeywordPanel(root); };
    });
    root.querySelectorAll(".kw-load-btn").forEach((b) => {
      b.onclick = () => {
        const p = (state.kwPlans || []).find((x) => String(x.id) === b.dataset.id);
        if (p) { state.kwActive = p; state.kwIntentFilter = "all"; renderSeoKeywordPanel(root); }
      };
    });
    root.querySelectorAll(".kw-del-btn").forEach((b) => {
      b.onclick = async () => {
        try {
          const res = await apiPost("/api/keywords/delete", { id: Number(b.dataset.id) });
          state.kwPlans = res.plans || [];
          if (state.kwActive && String(state.kwActive.id) === b.dataset.id) state.kwActive = state.kwPlans[0] || null;
          renderSeoKeywordPanel(root);
        } catch (e) { showToast(e.message, true); }
      };
    });
  }

  function renderSeo(root) {
    const isTr = currentLang() === "tr";
    const tab = state.seoTab || "tracker";
    root.innerHTML = `
      <div class="seo-tabs-bar" role="tablist">
        <button type="button" class="seo-tab-btn ${tab === "tracker" ? "active" : ""}" data-seotab="tracker">${isTr ? "Site Takibi & GEO" : "Site Tracker & GEO"}</button>
        <button type="button" class="seo-tab-btn ${tab === "gsc" ? "active" : ""}" data-seotab="gsc">Google Search Console</button>
        <button type="button" class="seo-tab-btn ${tab === "keywords" ? "active" : ""}" data-seotab="keywords">${isTr ? "Anahtar Kelime Planlayıcı" : "Keyword Planner"}</button>
      </div>
      <div id="seoTabPanel"></div>
    `;
    root.querySelectorAll("[data-seotab]").forEach((b) => {
      b.onclick = () => { state.seoTab = b.dataset.seotab; renderSeo(root); };
    });
    const host = $("seoTabPanel");
    if (tab === "gsc") renderSeoGscPanel(host);
    else if (tab === "keywords") renderSeoKeywordPanel(host);
    else renderSeoTrackerPanel(host);
  }

  // ── 10. Company Compare (Global CRM Pickers + Technical Analysis) ──
  function renderCompare(root) {
    const isTr = currentLang() === "tr";
    const c = state.lastCompareData;
    const webLeads = ((state.bootstrap && state.bootstrap.leads) || []).filter((l) => /^https?:\/\//i.test(l.website || ""));
    const defA = state.cmpPrefillA || defaultSiteDomain();
    const defB = state.cmpPrefillB || (webLeads[1] ? webLeads[1].website : "https://example.org");
    const winA = c && c.a && c.b && Number(c.a.overall_score || 0) > Number(c.b.overall_score || 0);
    const winB = c && c.a && c.b && Number(c.b.overall_score || 0) > Number(c.a.overall_score || 0);
    const delta = c && c.a && c.b ? Math.abs(Number(c.a.overall_score || 0) - Number(c.b.overall_score || 0)) : 0;
    const winnerText = c && c.a && c.b
      ? (winA ? `${c.a.domain} (+${delta} ${isTr ? "puan önde" : "pts ahead"})` : winB ? `${c.b.domain} (+${delta} ${isTr ? "puan önde" : "pts ahead"})` : (isTr ? "Eşit Skor" : "Tie"))
      : (isTr ? "Dengeli" : "Balanced");

    root.innerHTML = `
      <div class="card" style="margin-bottom:14px">
        <div class="card-head">
          <h3 class="card-title">${isTr ? "Karşılıklı Küresel Firma & Teknik Analiz" : "Side-by-Side Company Benchmark"}</h3>
          <span class="approval-meta">${isTr ? "Haritadan seçilen veya dünyadan çekilen herhangi iki firmayı kıyaslayın" : "Benchmark any two firms discovered worldwide"}</span>
        </div>
        <div class="form-grid">
          <label>${isTr ? "Firma A Web Sitesi" : "Company A URL"}<input id="cmpUrlA" type="url" value="${esc(defA)}" /></label>
          <label>${isTr ? "Firma B Web Sitesi" : "Company B URL"}<input id="cmpUrlB" type="url" value="${esc(defB)}" /></label>
          ${webLeads.length ? `
          <label>${isTr ? "CRM'den Firma A Seç" : "Pick A from CRM"}
            <select id="cmpPickA"><option value="">${isTr ? "Seçin..." : "Select..."}</option>${webLeads.map((l) => `<option value="${esc(l.website)}">${esc(l.business_name)} (${esc(l.website)})</option>`).join("")}</select>
          </label>
          <label>${isTr ? "CRM'den Firma B Seç" : "Pick B from CRM"}
            <select id="cmpPickB"><option value="">${isTr ? "Seçin..." : "Select..."}</option>${webLeads.map((l) => `<option value="${esc(l.website)}">${esc(l.business_name)} (${esc(l.website)})</option>`).join("")}</select>
          </label>` : ""}
        </div>
        <div class="toolbar-row">
          <input id="cmpKw" type="text" placeholder="${isTr ? "İsteğe bağlı hedef anahtar kelime" : "Optional target keyword"}" style="flex:1" />
          <button id="cmpRunBtn" class="btn btn-primary" type="button">${isTr ? "Teknik Analizi Başlat" : "Compare Websites"}</button>
        </div>
      </div>
      ${
        c && c.a && c.b
          ? `<div class="compare-hero">
              <div class="card compare-side ${winA ? "winner" : ""}">
                <div class="compare-domain">${esc(c.a.domain || (isTr ? "Firma A" : "Company A"))} ${winA ? `<span class="badge badge-ok">${isTr ? "Lider" : "Leader"}</span>` : ""}</div>
                <div class="compare-score-big">${c.a.overall_score ?? "-"}</div>
                <div class="seat-meter-track" style="margin-top:6px"><div class="seat-meter-fill" style="width:${Math.min(100, Number(c.a.overall_score || 0))}%"></div></div>
              </div>
              <div class="compare-vs">VS</div>
              <div class="card compare-side ${winB ? "winner" : ""}">
                <div class="compare-domain">${esc(c.b.domain || (isTr ? "Firma B" : "Company B"))} ${winB ? `<span class="badge badge-ok">${isTr ? "Lider" : "Leader"}</span>` : ""}</div>
                <div class="compare-score-big">${c.b.overall_score ?? "-"}</div>
                <div class="seat-meter-track" style="margin-top:6px"><div class="seat-meter-fill" style="width:${Math.min(100, Number(c.b.overall_score || 0))}%"></div></div>
              </div>
            </div>
            <div class="card">
              <h4 class="card-title" style="margin-bottom:10px">${isTr ? "Teknik Skor Tablosu:" : "Head-to-Head Scorecard:"} <span class="winner">${esc(winnerText)}</span></h4>
              <div class="table-wrap">
                <table class="bx-table">
                  <thead><tr><th>${isTr ? "Ölçüt" : "Metric"}</th><th>${esc(c.a.domain)}</th><th>${esc(c.b.domain)}</th><th>${isTr ? "Öne Çıkan" : "Winner"}</th></tr></thead>
                  <tbody>
                    ${(c.matrix || [])
                      .map(
                        (m) => `<tr>
                          <td><strong>${esc(m.metric)}</strong></td>
                          <td class="${m.winner === "a" ? "win-cell-a" : ""}">${esc(m.a)}</td>
                          <td class="${m.winner === "b" ? "win-cell-b" : ""}">${esc(m.b)}</td>
                          <td>${esc(m.winner === "a" ? c.a.domain : m.winner === "b" ? c.b.domain : (isTr ? "Eşit" : "Tie"))}</td>
                        </tr>`
                      )
                      .join("")}
                  </tbody>
                </table>
              </div>
            </div>`
          : `<div class="empty-box">${esc((c && c.error) || (isTr ? "Otorite, hız, GEO uyumu ve SEO meta verilerini yan yana kıyaslamak için iki web sitesi girin veya haritadan 'Kıyasla A/B' seçin." : "Enter two domains or pick 'Compare A/B' from OpenFreeMap."))}</div>`
      }
    `;

    if ($("cmpPickA")) $("cmpPickA").onchange = () => { if ($("cmpPickA").value) $("cmpUrlA").value = $("cmpPickA").value; };
    if ($("cmpPickB")) $("cmpPickB").onchange = () => { if ($("cmpPickB").value) $("cmpUrlB").value = $("cmpPickB").value; };
    $("cmpRunBtn").onclick = async () => {
      try {
        showToast(isTr ? "İki firma teknik olarak kıyaslanıyor..." : "Comparing both domains...");
        const res = await apiPost("/api/compare/companies", {
          url_a: $("cmpUrlA").value,
          url_b: $("cmpUrlB").value,
          keyword: $("cmpKw").value,
        });
        state.lastCompareData = res.data;
        renderCompare(root);
      } catch (e) {
        showToast(e.message, true);
      }
    };
  }

  // ── 11. Domain & Open-Source People/Authority Intelligence ──
  function renderDomain(root) {
    const isTr = currentLang() === "tr";
    const d = state.lastDomainData;
    const p = (d && d.people_intel) || state.lastPeopleIntel;
    const tr = (d && d.traffic) || {};
    const crt = tr.crtsh || {};
    const tranco = tr.tranco || {};
    const bl = (d && d.backlinks) || {};

    root.innerHTML = `
      <div class="card" style="margin-bottom:14px">
        <div class="card-head">
          <h3 class="card-title">${isTr ? "Açık Kaynak Alan Adı & Kişi İstihbaratı" : "Open-Source Domain & People Intelligence"}</h3>
          <span class="approval-meta">${isTr ? "Canlı RDAP, Tranco 1M, crt.sh SSL kayıtları, CommonCrawl ve Schema.org JSON-LD verileri" : "Live RDAP, Tranco Top 1M, crt.sh CT logs, CommonCrawl & Schema.org JSON-LD extraction"}</span>
        </div>
        <div class="toolbar-row">
          <input id="domUrl" type="url" value="${esc(defaultSiteDomain())}" style="flex:1;min-width:220px" />
          <input id="domKw" type="text" placeholder="${isTr ? "Anahtar kelime (isteğe bağlı)" : "SERP keyword (optional)"}" style="width:240px" />
          <button id="domRunBtn" class="btn btn-primary" type="button">${isTr ? "Canlı Verileri İncele" : "Inspect Live Open Data"}</button>
          <button id="domPeopleBtn" class="btn btn-teal" type="button">${isTr ? "Kişi & İletişim Çıkar" : "Extract People & Contacts"}</button>
        </div>
      </div>
      ${
        d
          ? `<div class="kpi-grid">
              <div class="kpi-card"><div class="kpi-label">${isTr ? "Teknik Otorite" : "Technical Authority"}</div><div class="kpi-value">${(d.authority && d.authority.da_score) ?? 0}</div><p class="approval-meta">${esc((d.authority && d.authority.level) || "")}</p></div>
              <div class="kpi-card"><div class="kpi-label">${isTr ? "Alan Adı Yaşı" : "RDAP / Archive Age"}</div><div class="kpi-value">${(d.age && d.age.age_years) ?? 0} ${isTr ? "yıl" : "yrs"}</div><p class="approval-meta">${esc((d.age && d.age.first_seen) || (isTr ? "Bilinmiyor" : "Unknown"))} (${esc((d.age && d.age.source) || "")})</p></div>
              <div class="kpi-card"><div class="kpi-label">${isTr ? "CommonCrawl Kayıtları" : "CommonCrawl Blocks"}</div><div class="kpi-value">${bl.commoncrawl_urls ?? bl.estimated_backlinks ?? 0}</div><p class="approval-meta">CMS: ${esc(tr.cms || (isTr ? "Ölçüldü" : "Measured"))}</p></div>
              <div class="kpi-card"><div class="kpi-label">${isTr ? "crt.sh Alt Alan Adı" : "crt.sh Subdomains"}</div><div class="kpi-value">${bl.ct_subdomains ?? crt.subdomain_count ?? 0}</div><p class="approval-meta">${crt.cert_count || 0} ${isTr ? "SSL sertifikası" : "SSL certs"}</p></div>
              <div class="kpi-card"><div class="kpi-label">${isTr ? "Tranco 1M Sırası" : "Tranco 1M Rank"}</div><div class="kpi-value">${tranco.ranked ? "#" + tranco.rank : (isTr ? "Sırasız" : "Unranked")}</div><p class="approval-meta">Sitemap: ${tr.sitemap_urls || 0} URL</p></div>
            </div>
            <div class="card" style="margin-bottom:14px">
              <div class="card-head"><h3 class="card-title">${isTr ? "Doğrulanmış Açık Kaynak Sinyalleri" : "Verified Open-Source Signals"}</h3></div>
              <ul class="rec-list">${(bl.sources || []).map((s) => `<li>${esc(s)}</li>`).join("") || `<li>${isTr ? "Henüz dış sinyal kaydedilmedi." : "No external signals recorded yet."}</li>`}</ul>
            </div>`
          : `<div class="empty-box" style="margin-bottom:14px">${isTr ? "RDAP kayıt yaşı, Tranco sırası, crt.sh SSL alt alan adları, CommonCrawl verisi ve iletişim kişilerini incelemek için canlı sorgu çalıştırın." : "Run a live lookup to inspect RDAP registration age, Tranco rank, crt.sh SSL subdomains, CommonCrawl footprint, and verified team contacts."}</div>`
      }
      ${
        p && !p.error
          ? `<div class="osint-grid">
              <div class="card">
                <div class="card-head"><h3 class="card-title">${isTr ? "Çıkarılan Kişiler" : "Extracted People"} (${(p.people || []).length})</h3></div>
                ${
                  (p.people || []).length
                    ? (p.people || []).map((per) => `<div class="approval-item"><div><div class="approval-title">${esc(per.name)}</div><div class="approval-meta">${esc(per.role)}${per.email ? " | " + esc(per.email) : ""}</div></div><span class="badge badge-info">${esc(per.source)}</span></div>`).join("")
                    : `<p class="approval-meta">${isTr ? "Açık sayfalarda Schema.org Person kaydı bulunamadı." : "No Schema.org Person entries declared on public pages."}</p>`
                }
              </div>
              <div class="card">
                <div class="card-head"><h3 class="card-title">${isTr ? "Doğrulanmış Açık İletişim" : "Verified Public Contacts"}</h3></div>
                <div class="kv-list">
                  <div class="kv-key">${isTr ? "E-postalar" : "Emails"}</div><div class="kv-val">${esc((p.emails || []).join(", ") || (isTr ? "Bulunamadı" : "None found"))}</div>
                  <div class="kv-key">${isTr ? "Telefonlar" : "Phones"}</div><div class="kv-val">${esc((p.phones || []).join(", ") || (isTr ? "Bulunamadı" : "None found"))}</div>
                  <div class="kv-key">${isTr ? "Kayıt Kuruluşu" : "RDAP Registrar"}</div><div class="kv-val">${esc((p.rdap && p.rdap.registrar) || (isTr ? "Gizli / Korumalı" : "Privacy-redacted"))}</div>
                </div>
                <div class="chip-list" style="margin-top:10px">
                  ${(p.socials || [])
                    .filter((s) => safeExternalUrl(s && s.url))
                    .map((s) => `<a href="${esc(safeExternalUrl(s.url))}" target="_blank" rel="noopener noreferrer" class="data-chip">${esc(s.platform)}</a>`)
                    .join("")}
                </div>
              </div>
              <div class="card">
                <div class="card-head"><h3 class="card-title">${isTr ? "CRM Kaydı & Taranan Sayfalar" : "CRM Action & Checked Pages"}</h3></div>
                <p class="approval-meta">${isTr ? `${esc(p.domain)} alan adından ${(p.checked_pages || []).length} sayfa tarandı:` : `Audited ${(p.checked_pages || []).length} live page(s) from ${esc(p.domain)}:`}</p>
                <div class="chip-list">${(p.checked_pages || []).map((u) => `<span class="data-chip">${esc(u)}</span>`).join("")}</div>
                <button id="domSaveLeadBtn" class="btn btn-teal btn-sm" style="margin-top:12px" type="button">${isTr ? "İletişim Bilgisini CRM'e Kaydet" : "Save Extracted Contact to CRM"}</button>
              </div>
            </div>`
          : ""
      }
    `;

    $("domRunBtn").onclick = async () => {
      try {
        showToast(isTr ? "RDAP, crt.sh, Tranco ve CommonCrawl sorgulanıyor..." : "Querying RDAP, crt.sh, Tranco & CommonCrawl...");
        const res = await apiPost("/api/domain/analyze", {
          url: $("domUrl").value,
          keyword: $("domKw").value,
        });
        state.lastDomainData = res.data;
        state.lastPeopleIntel = res.data.people_intel || null;
        renderDomain(root);
      } catch (e) {
        showToast(e.message, true);
      }
    };

    $("domPeopleBtn").onclick = async () => {
      try {
        showToast(isTr ? "Açık kişi, JSON-LD ve iletişim verileri çıkarılıyor..." : "Extracting verified people, JSON-LD & public contacts...");
        const res = await apiPost("/api/intel/people", { url: $("domUrl").value });
        state.lastPeopleIntel = res;
        if (state.lastDomainData) state.lastDomainData.people_intel = res;
        renderDomain(root);
      } catch (e) {
        showToast(e.message, true);
      }
    };

    if ($("domSaveLeadBtn") && p) {
      $("domSaveLeadBtn").onclick = async () => {
        try {
          const res = await apiPost("/api/leads", {
            business_name: p.domain,
            email: (p.emails || [])[0] || "",
            phone: (p.phones || [])[0] || "",
            website: p.url || $("domUrl").value,
            stage: "New",
            source: "open_intel",
            notes: (p.people || []).map((per) => `${per.name} (${per.role})`).join("; "),
          });
          state.bootstrap.leads = res.leads;
          updateChrome();
          showToast(isTr ? `${p.domain} iletişim bilgileri CRM'e kaydedildi.` : `Saved ${p.domain} with verified public contacts to CRM.`, "success");
        } catch (err) {
          showToast(err.message, true);
        }
      };
    }
  }

  // ── 12. Regional Competitor Audit ───────────────────────────
  function renderCompetitors(root) {
    const cs = state.bootstrap.competitor_status || {};
    const defaultCity = (state.bootstrap.app_settings && state.bootstrap.app_settings.default_city) || "Austin";
    const items = cs.items || [];

    root.innerHTML = `
      <div class="card" style="margin-bottom:14px">
        <div class="card-head"><h3 class="card-title">${esc(tr("rk_title", "Regional Competitor Discovery & PDF Report"))}</h3></div>
        <div class="toolbar-row">
          <input id="rkQuery" type="text" placeholder="${esc(tr("rk_query_ph", "Niche query"))}" value="${esc(cs.query || "")}" style="flex:1 1 200px;min-width:160px" />
          <input id="rkCity" type="text" placeholder="${esc(tr("rk_city_ph", "City"))}" value="${esc(cs.city || defaultCity)}" style="width:170px;min-width:130px" />
          <button id="rkStartBtn" class="btn btn-primary" type="button" ${cs.running ? "disabled" : ""}>${esc(tr("rk_start_btn", "Audit Competitors"))}</button>
          <a href="/api/competitors/pdf-download" target="_blank" class="btn btn-secondary">${esc(tr("rk_pdf_btn", "Export PDF"))}</a>
        </div>
        <p class="status-note" style="margin-top:8px">${esc((!cs.status || cs.status === "Idle") ? (currentLang() === "tr" ? "Hazır" : "Idle") : cs.status)}</p>
      </div>
      <div class="card">
        <div class="table-wrap">
          <table class="bx-table">
            <thead><tr><th>${esc(tr("rk_th_comp", "Competitor"))}</th><th>${esc(tr("rk_th_rating", "Rating"))}</th><th>${esc(tr("rk_th_web", "Website"))}</th><th>${esc(tr("rk_th_str", "Strengths"))}</th></tr></thead>
            <tbody>
              ${items
                .map(
                  (it) => `<tr>
                    <td><strong>${esc(it.company || "-")}</strong><div class="approval-meta">${esc(it.address || "")}</div></td>
                    <td>${esc(it.rating || "-")} (${esc(it.review_count || 0)})</td>
                    <td>${esc(it.website || "-")}</td>
                    <td>${esc((it.strengths || []).join(", ") || "-")}</td>
                  </tr>`
                )
                .join("") || `<tr><td colspan="4">${esc(tr("rk_empty", "Run a regional audit to inspect competitors and push pins to OpenFreeMap."))}</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>
    `;

    $("rkStartBtn").onclick = async () => {
      try {
        const res = await apiPost("/api/competitors/start", {
          query: $("rkQuery").value,
          city: $("rkCity").value,
        });
        state.bootstrap.competitor_status = res.status;
        startCompetitorPolling();
        renderCompetitors(root);
      } catch (e) {
        showToast(e.message, true);
      }
    };
    if (cs.running) startCompetitorPolling();
  }

  function startCompetitorPolling() {
    clearInterval(state.competitorPollTimer);
    state.competitorPollTimer = setInterval(async () => {
      try {
        const cs = await apiGet("/api/competitors/status");
        state.bootstrap.competitor_status = cs;
        if (!cs.running) clearInterval(state.competitorPollTimer);
        if (state.view === "competitors") renderCompetitors($("viewRoot"));
      } catch (_) {}
    }, 1800);
  }

  // ── 13. AI Site Chat ────────────────────────────────────────
  function renderChat(root) {
    const isTr = currentLang() === "tr";
    root.innerHTML = `
      <div class="card" style="margin-bottom:14px">
        <div class="card-head"><h3 class="card-title">${isTr ? "AI Web Sitesi Araştırma Asistanı" : "AI Website Research Assistant"}</h3></div>
        <div class="toolbar-row">
          <input id="chUrl" type="url" value="${esc(state.loadedChatUrl || defaultSiteDomain())}" style="flex:1" placeholder="https://hedeffirma.com" />
          <button id="chLoadBtn" class="btn btn-primary" type="button">${isTr ? "Site İçeriğini Yükle" : "Load Website Text"}</button>
        </div>
      </div>
      <div class="card">
        <div class="rec-list" id="chMessages" style="max-height:320px;overflow:auto;margin-bottom:12px">
          ${state.chatHistory
            .map(
              (m) => `<div class="approval-item">
                <div>
                  <div class="approval-meta">${m.role === "user" ? (isTr ? "SİZ" : "YOU") : (isTr ? "AI ASİSTAN" : "AI ASSISTANT")}</div>
                  <div class="timeline-text">${esc(m.content)}</div>
                </div>
              </div>`
            )
            .join("") || `<div class="empty-box">${isTr ? "Bir firma adresi yükleyin ve hizmetleri, hedef kitlesi veya satış stratejisi hakkında sorular sorun." : "Load a target company URL and ask strategic B2B sales or positioning questions."}</div>`}
        </div>
        <div class="toolbar-row">
          <input id="chAskInput" type="text" placeholder="${isTr ? "Bu firma ne hizmet veriyor, nasıl teklif sunmalıyız?" : "What services does this firm offer and how should we pitch them?"}" style="flex:1" />
          <button id="chAskBtn" class="btn btn-teal" type="button">${isTr ? "AI'a Sor" : "Ask AI"}</button>
        </div>
      </div>
    `;

    $("chLoadBtn").onclick = async () => {
      try {
        const res = await apiPost("/api/chat/load-site", { url: $("chUrl").value });
        state.loadedChatUrl = res.url;
        state.chatHistory = [];
        showToast(isTr ? `${res.title} sayfasından ${res.char_count} karakter yüklendi.` : `Loaded ${res.char_count} characters from ${res.title}`, "success");
        renderChat(root);
      } catch (e) {
        showToast(e.message, true);
      }
    };
    const sendAsk = async () => {
      const q = $("chAskInput").value.trim();
      if (!q) return;
      try {
        const res = await apiPost("/api/chat/ask", {
          url: state.loadedChatUrl || $("chUrl").value,
          history: state.chatHistory,
          question: q,
        });
        state.chatHistory.push({ role: "user", content: q });
        state.chatHistory.push({ role: "assistant", content: res.answer });
        renderChat(root);
      } catch (e) {
        showToast(e.message, true);
      }
    };
    $("chAskBtn").onclick = sendAsk;
    $("chAskInput").onkeydown = (ev) => {
      if (ev.key === "Enter") {
        ev.preventDefault();
        sendAsk();
      }
    };
  }

  function formatAiReplyHtml(raw) {
    const lines = String(raw || "").split(/\r?\n/);
    const out = [];
    for (const ln of lines) {
      const t = ln.trim();
      if (!t) continue;
      let safe = esc(t).replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
      if (safe.startsWith("### ")) {
        out.push(`<div class="ai-h">${safe.slice(4)}</div>`);
      } else if (safe.startsWith("## ")) {
        out.push(`<div class="ai-h">${safe.slice(3)}</div>`);
      } else if (safe.startsWith("- ")) {
        const indent = ln.startsWith("  ") ? " ai-bullet-sub" : "";
        out.push(`<div class="ai-bullet${indent}">&bull; ${safe.slice(2)}</div>`);
      } else {
        out.push(`<div class="ai-p">${safe}</div>`);
      }
    }
    return out.join("") || esc(raw || "");
  }

  // ── 13a. Configurable Operational AI Assistant & Copilot ────
  function renderAssistant(root) {
    const isTr = currentLang() === "tr";
    const tab = state.assistantTab || "chat";

    const loadAssistant = async (silent) => {
      try {
        state.assistantState = await apiGet("/api/assistant/state");
        if (state.view === "assistant" && !silent) renderAssistant(root);
      } catch (err) {
        if (!silent) showToast(err.message, true);
      }
    };

    if (!state.assistantState) {
      root.innerHTML = `<div class="card"><p class="status-note">${isTr ? "AI Asistan ayarları yükleniyor..." : "Loading AI Assistant..."}</p></div>`;
      loadAssistant(false);
      return;
    }

    const st = state.assistantState;
    const cfg = st.config || {};
    const usage = st.usage || {};
    const docs = st.documents || [];
    const actions = st.actions || [];
    const providers = cfg.providers_catalog || {};
    const sectors = cfg.sectors_catalog || {};
    const limits = cfg.limits || {};
    const persona = cfg.persona || {};
    const perms = cfg.permissions || {};
    const keys = cfg.provider_keys || {};
    const activeProv = cfg.provider || "openrouter";
    const activeKeyInfo = keys[activeProv] || {};
    const isPrivacy = Boolean(cfg.local_only_privacy_mode) || activeProv === "ollama";
    const tierBadgeCls = isPrivacy ? "badge-ok" : (!activeKeyInfo.has_key ? "badge-muted" : (cfg.tier === "free" ? "badge-ok" : "badge-info"));
    const tierBadgeTxt = cfg.local_only_privacy_mode
      ? (isTr ? "Yerel Gizlilik Modu (Veri Dışarı Çıkmaz)" : "Local Privacy Mode (Zero External Calls)")
      : (activeProv === "ollama"
        ? (isTr ? "Ollama Yerel Model (127.0.0.1)" : "Ollama Local Model (127.0.0.1)")
        : (!activeKeyInfo.has_key
          ? (isTr ? "Yerel Veri Motoru (API Anahtarsız)" : "Local Data Engine (No API Key)")
          : (cfg.tier === "free" ? (isTr ? "Ücretsiz Model (:free)" : "Free-Tier Model (:free)") : (isTr ? "Ücretli API Sağlayıcı" : "Paid API Provider"))));

    const tabs = [
      { id: "chat", label: isTr ? "Sohbet & Operasyon" : "Chat & Operations" },
      { id: "api", label: isTr ? "API & Limitler" : "API & Quotas" },
      { id: "persona", label: isTr ? "Sektör & Sistem Promptu" : "Sector & Prompt" },
      { id: "knowledge", label: isTr ? "Bilgi Bankası & Yetkiler" : "Knowledge & Permissions" },
    ];

    const quickPrompts = isTr
      ? [
          "Bugün yapılması gereken işleri listele",
          "Gecikmiş görevleri özetle",
          "Takip edilmesi gereken sıcak müşterileri göster",
          "Bu haftalık operasyon raporu hazırla",
          "/tema koyu",
          "/git harita",
          "/git entegrasyon",
        ]
      : [
          "List today's tasks and priorities",
          "Summarize overdue tasks",
          "Show hot leads that need follow-up",
          "Generate a weekly activity report",
          "/theme dark",
          "/go map",
          "/go integrations",
        ];

    const pendingActions = actions.filter((a) => a.status === "pending");
    let panel = "";

    if (tab === "chat") {
      panel = `
        <div class="grid-2">
          <div class="card">
            <div class="card-head" style="flex-wrap:wrap;gap:8px">
              <div>
                <h3 class="card-title">${isTr ? "Findix365 AI Operasyon Asistanı" : "Findix365 Operational AI Assistant"}</h3>
                <p class="status-note" style="margin-top:2px">${isTr ? "Yalnızca izin verilen gerçek CRM/ERP verilerini ve yüklediğiniz dokümanları kullanır. Kontrolsüz SQL çalıştırmaz." : "Answers strictly from authorized live CRM/ERP data and uploaded docs. Never runs raw SQL."}</p>
              </div>
              <span class="badge ${tierBadgeCls}">${esc(tierBadgeTxt)}</span>
            </div>

            <div class="ai-chip-bar">
              ${quickPrompts.map((qp) => `<button type="button" class="ai-prompt-chip" data-qprompt="${esc(qp)}">${esc(qp)}</button>`).join("")}
            </div>

            <div id="aiChatStream" class="ai-chat-box" role="log" aria-live="polite">
              ${state.assistantChat.length
                ? state.assistantChat.map((m) => `<div class="ai-msg ${m.role === "user" ? "user" : "assistant"}"><div class="ai-msg-head"><strong>${m.role === "user" ? (isTr ? "Siz" : "You") : "Findix365 AI"}</strong>${m.meta ? ` <span>(${esc(m.meta)})</span>` : ""}</div><div class="ai-msg-body">${m.role === "user" ? esc(m.content) : formatAiReplyHtml(m.content)}</div></div>`).join("")
                : `<div class="empty-box">${isTr ? "Yukarıdaki hızlı komutlara tıklayın veya bir soru yazın. Hızlı işlem önerisi için '/task ...' veya '/lead ...' kullanabilirsiniz." : "Click a quick prompt above or type a question. Use '/task ...' or '/lead ...' to queue a confirmed CRM action."}</div>`}
            </div>

            <div class="toolbar-row">
              <input id="aiPromptInput" type="text" placeholder="${isTr ? "Soru yazın veya '/task Yarın teklif ara'..." : "Ask about tasks, leads, ERP or '/task Follow up Acme'..."}" style="flex:1;min-width:200px" />
              <button id="aiSendBtn" class="btn btn-primary" type="button" data-tip="${isTr ? "Asistana izin verilen canlı verilerle sorgu gönderir." : "Send prompt grounded in authorized CRM/ERP data."}">${isTr ? "Gönder" : "Send"}</button>
              <button id="aiClearChatBtn" class="btn btn-secondary btn-sm" type="button">${isTr ? "Temizle" : "Clear"}</button>
            </div>
          </div>

          <div style="display:flex;flex-direction:column;gap:14px">
            <div class="card">
              <div class="card-head">
                <h3 class="card-title">${isTr ? "Onay Bekleyen İşlemler" : "Pending Action Confirmations"} (${pendingActions.length})</h3>
                <button id="aiRefreshBtn" class="btn btn-secondary btn-sm" type="button">${isTr ? "Yenile" : "Refresh"}</button>
              </div>
              ${pendingActions.length
                ? pendingActions.map((a) => `<div class="approval-item">
                    <div>
                      <div class="approval-title">${esc(a.summary)}</div>
                      <div class="approval-meta">${esc(a.action_type)} &middot; ${esc(a.proposed_by || "-")} &middot; ${esc(a.created_at || "")}</div>
                    </div>
                    <div style="display:flex;gap:4px">
                      <button type="button" class="btn btn-teal btn-sm ai-act-btn" data-id="${a.id}" data-ok="1">${isTr ? "Onayla" : "Approve"}</button>
                      <button type="button" class="btn btn-danger btn-sm ai-act-btn" data-id="${a.id}" data-ok="0">${isTr ? "İptal" : "Cancel"}</button>
                    </div>
                  </div>`).join("")
                : `<p class="approval-meta">${isTr ? "Onay bekleyen asistan işlemi yok." : "No actions awaiting approval."}</p>`}
            </div>

            <div class="card">
              <div class="card-head">
                <h3 class="card-title">${isTr ? "Asistan İşlem Geçmişi (Audit Log)" : "Action Audit Log"}</h3>
              </div>
              <div class="table-wrap" style="max-height:220px;overflow:auto">
                <table class="op-table">
                  <thead><tr><th>${isTr ? "İşlem" : "Action"}</th><th>${isTr ? "Durum" : "Status"}</th><th>${isTr ? "Tarih" : "Time"}</th></tr></thead>
                  <tbody>
                    ${actions.slice(0, 10).map((a) => `<tr>
                      <td><strong>${esc(a.summary)}</strong><br/><span class="approval-meta">${esc(a.result_note || "")}</span></td>
                      <td><span class="badge ${a.status === "executed" ? "badge-ok" : a.status === "pending" ? "badge-info" : "badge-muted"}">${esc(a.status)}</span></td>
                      <td>${esc(String(a.created_at || "").slice(5, 16))}</td>
                    </tr>`).join("") || `<tr><td colspan="3">${isTr ? "Henüz kaydedilen işlem yok." : "No recorded actions yet."}</td></tr>`}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      `;
    } else if (tab === "api") {
      const pEntry = providers[activeProv] || { models: [] };
      const modelsList = pEntry.models || [];
      panel = `
        <div class="card" style="margin-bottom:14px">
          <div class="card-head" style="flex-wrap:wrap;gap:8px">
            <div>
              <h3 class="card-title">${isTr ? "Sağlayıcı, Model & Maliyet/Kota Limitleri" : "Provider, Model & Usage Quotas"}</h3>
              <p class="status-note" style="margin-top:2px">${esc(cfg.tier_notice || "")}</p>
            </div>
            <span class="badge ${tierBadgeCls}">${esc(tierBadgeTxt)}</span>
          </div>

          <div class="form-grid">
            <label>${isTr ? "API Sağlayıcısı" : "AI Provider"}
              <select id="aiProvSel">
                ${Object.values(providers).map((p) => `<option value="${esc(p.id)}" ${p.id === activeProv ? "selected" : ""}>${esc(p.label)}</option>`).join("")}
              </select>
            </label>
            <label>${isTr ? "Önerilen Modeller" : "Model Selection"}
              <select id="aiModelPreset">
                ${modelsList.map((m) => `<option value="${esc(m.id)}" ${m.id === cfg.model ? "selected" : ""}>${esc(m.label)}</option>`).join("")}
              </select>
            </label>
            <label>${isTr ? "Aktif Model ID (özel yazılabilir)" : "Active Model ID (custom allowed)"}
              <input id="aiModelCustom" type="text" value="${esc(cfg.model || "")}" />
            </label>
            <label>${isTr ? "API Anahtarı (gitignored kasa)" : "API Key (local vault)"} (${esc(activeKeyInfo.hint || (isTr ? "ayarlanmadı" : "unset"))})
              <input id="aiApiKeyInp" type="password" placeholder="${isTr ? "Değiştirmek için yeni anahtar girin" : "Enter key to save or replace"}" autocomplete="off" />
            </label>
            <label>${isTr ? "Özel Uç Nokta (OpenAI uyumlu, opsiyonel)" : "Custom Endpoint (optional)"}
              <input id="aiEndpointInp" type="url" value="${esc(cfg.custom_endpoint || "")}" placeholder="https://openrouter.ai/api/v1/chat/completions" />
            </label>
            <label>${isTr ? "Yanıt Token Limiti (Max Tokens)" : "Max Output Tokens"}
              <input id="aiMaxTok" type="number" min="128" max="8192" value="${limits.max_tokens || 900}" />
            </label>
            <label>${isTr ? "Günlük İstek Limiti" : "Daily Request Limit"}
              <input id="aiDayLim" type="number" min="1" value="${limits.daily_request_limit || 100}" />
            </label>
            <label>${isTr ? "Aylık İstek Limiti" : "Monthly Request Limit"}
              <input id="aiMonLim" type="number" min="1" value="${limits.monthly_request_limit || 2000}" />
            </label>
            <label>${isTr ? "Aylık Token Limiti" : "Monthly Token Limit"}
              <input id="aiMonTok" type="number" min="1000" value="${limits.monthly_token_limit || 1500000}" />
            </label>
            <label>${isTr ? "Aylık Bütçe Sınırı (USD, ücretli modeller)" : "Monthly Budget Cap (USD)"}
              <input id="aiBudget" type="number" min="0" step="0.5" value="${limits.monthly_budget_usd != null ? limits.monthly_budget_usd : 10}" />
            </label>
          </div>
          <label class="ai-privacy-box">
            <input id="aiPrivacyMode" type="checkbox" ${cfg.local_only_privacy_mode ? "checked" : ""} />
            <span><strong>${isTr ? "Yerel Gizlilik Modu (Veriyi Dışarı Çıkarma):" : "Local Privacy Mode (No Data Leaves PC):"}</strong> ${isTr ? "Açıkken hiçbir CRM/ERP verisi harici bulut API'lerine gönderilmez; yalnızca Yerel Veri Motoru veya yerel Ollama (127.0.0.1:11434) kullanılır." : "Blocks all external cloud AI calls; uses only Local Data Engine or local Ollama (127.0.0.1:11434)."}</span>
          </label>
          <p class="status-note" style="margin:8px 0">${isTr ? "Önemli Not: Ücretsiz (:free) model kotası harici sağlayıcılar tarafından değiştirilebilir. Tamamen çevrimdışı kullanım için sağlayıcı olarak Ollama (127.0.0.1) seçebilir veya API anahtarı olmadan Yerel Veri Motoru ile devam edebilirsiniz." : "Note: External free-tier quotas vary. For 100% offline usage pick Ollama (127.0.0.1) or keep the built-in Local Data Engine with no API key."}</p>
          <div class="toolbar-row" style="margin-top:8px;flex-wrap:wrap">
            <button id="aiSaveCfgBtn" class="btn btn-primary" type="button">${isTr ? "API Ayarlarını Kaydet" : "Save API & Limits"}</button>
            <button id="aiTestConnBtn" class="btn btn-teal" type="button">${isTr ? "Bağlantıyı Test Et" : "Test Connection"}</button>
            ${state.assistantLastTest ? `<span class="badge ${state.assistantLastTest.ok ? "badge-ok" : "badge-danger"}">${esc(state.assistantLastTest.message)}</span>` : ""}
          </div>
        </div>

        <div class="card">
          <div class="card-head"><h3 class="card-title">${isTr ? "API Kullanım İstatistikleri" : "Usage Telemetry"}</h3></div>
          <div class="perf-kpi-grid">
            <div class="perf-kpi-card"><div class="perf-kpi-label">${isTr ? "Bugünkü İstek" : "Requests Today"}</div><div class="perf-kpi-val">${usage.today_requests || 0} / ${limits.daily_request_limit || 100}</div></div>
            <div class="perf-kpi-card"><div class="perf-kpi-label">${isTr ? "Aylık İstek" : "Requests This Month"}</div><div class="perf-kpi-val">${usage.month_requests || 0} / ${limits.monthly_request_limit || 2000}</div></div>
            <div class="perf-kpi-card"><div class="perf-kpi-label">${isTr ? "Aylık Token" : "Monthly Tokens"}</div><div class="perf-kpi-val">${(usage.month_tokens || 0).toLocaleString()}</div></div>
            <div class="perf-kpi-card"><div class="perf-kpi-label">${isTr ? "Tahmini Maliyet (USD)" : "Est. Cost (USD)"}</div><div class="perf-kpi-val">$${Number(usage.month_cost_usd || 0).toFixed(4)}</div></div>
          </div>
        </div>
      `;
    } else if (tab === "persona") {
      panel = `
        <div class="card">
          <div class="card-head" style="flex-wrap:wrap;gap:8px">
            <h3 class="card-title">${isTr ? "Sektörel Yapılandırma & Sistem Talimatı" : "Sector Preset & System Prompt"}</h3>
            <button id="aiResetPromptBtn" class="btn btn-secondary btn-sm" type="button">${isTr ? "Varsayılan Prompt'a Dön" : "Reset to Default Prompt"}</button>
          </div>
          <div class="form-grid">
            <label>${isTr ? "Faaliyet Sektörü" : "Business Sector"}
              <select id="aiSectorSel">
                ${Object.entries(sectors).map(([k, v]) => `<option value="${esc(k)}" ${persona.sector === k ? "selected" : ""}>${esc(isTr ? v.tr : v.en)}</option>`).join("")}
              </select>
            </label>
            <label>${isTr ? "Asistan Rolü" : "Assistant Role"}
              <input id="aiRoleInp" type="text" value="${esc(persona.assistant_role || "")}" />
            </label>
            <label>${isTr ? "Yanıt Dili Tercihi" : "Response Language"}
              <select id="aiLangSel">
                <option value="auto" ${(persona.language_pref || "auto") === "auto" ? "selected" : ""}>${isTr ? "Otomatik (Arayüz Dili)" : "Auto (UI Language)"}</option>
                <option value="tr" ${persona.language_pref === "tr" ? "selected" : ""}>Türkçe</option>
                <option value="en" ${persona.language_pref === "en" ? "selected" : ""}>English</option>
              </select>
            </label>
            <label>${isTr ? "İşletme Bilgileri" : "Business Context"}
              <input id="aiBizInfo" type="text" value="${esc(persona.business_info || "")}" placeholder="${isTr ? "Örn. B2B güneş enerjisi ve montaj hizmeti" : "e.g. Regional B2B HVAC distributor"}" />
            </label>
          </div>
          <label class="full-label" style="margin-top:8px">
            ${isTr ? "Sistem Promptu (Davranış & Güvenlik Talimatı)" : "System Prompt (Behavior & Guardrails)"}
            <textarea id="aiSysPrompt" rows="5">${esc(persona.system_prompt || cfg.default_system_prompt || "")}</textarea>
          </label>
          <div class="form-grid" style="margin-top:8px">
            <label>${isTr ? "Çalışma Kuralları" : "Working Rules"}<textarea id="aiWorkRules" rows="2">${esc(persona.working_rules || "")}</textarea></label>
            <label>${isTr ? "Yapmaması Gereken İşlemler" : "Forbidden Actions"}<textarea id="aiForbidRules" rows="2">${esc(persona.forbidden_actions || "")}</textarea></label>
          </div>
          <div class="toolbar-row" style="margin-top:10px">
            <button id="aiSavePersonaBtn" class="btn btn-primary" type="button">${isTr ? "Sektör & Prompt Ayarlarını Kaydet" : "Save Persona & Prompt"}</button>
          </div>
        </div>
      `;
    } else {
      const modPerms = [
        ["allow_leads", isTr ? "CRM Müşteri & Fırsat Kayıtları" : "CRM Leads & Pipeline"],
        ["allow_tasks", isTr ? "Görevler & Son Tarihler" : "Tasks & Due Dates"],
        ["allow_quotes", isTr ? "Ticari Teklifler" : "Commercial Quotes"],
        ["allow_erp", isTr ? "ERP Özet KPI (Cari / Fatura / Kasa)" : "ERP Summary KPIs"],
        ["allow_inventory", isTr ? "Stok & Kritik Seviye Uyarıları" : "Inventory & Low-Stock Alerts"],
        ["allow_reports", isTr ? "Günlük E-posta & Rapor İstatistikleri" : "Outreach & Activity Reports"],
        ["allow_company_info", isTr ? "Şirket Profili Bilgileri" : "Company Profile Metadata"],
        ["allow_documents", isTr ? "Yüklenen Şirket Dokümanları (RAG)" : "Uploaded Documents (RAG Retrieval)"],
      ];
      const actPerms = [
        ["allow_create_task", isTr ? "Görev oluşturma önerisine izin ver" : "Allow proposing new tasks"],
        ["allow_create_lead", isTr ? "Yeni müşteri kaydı önerisine izin ver" : "Allow proposing new CRM leads"],
        ["allow_update_stage", isTr ? "Aşama güncelleme önerisine izin ver" : "Allow proposing stage updates"],
        ["require_action_confirmation", isTr ? "Tüm işlemlerde kullanıcı onayı zorunlu olsun" : "Require explicit approval before executing"],
      ];
      panel = `
        <div class="grid-equal-2">
          <div class="card">
            <h3 class="card-title" style="margin-bottom:8px">${isTr ? "Modül Veri Erişimi & İşlem Yetkileri" : "Module Data Access & Action Permissions"}</h3>
            <div class="perf-toggle-list" style="margin-top:6px">
              ${modPerms.map(([k, lbl]) => `<label class="perf-toggle-item"><span>${esc(lbl)}</span><input type="checkbox" class="ai-perm-chk" data-pkey="${k}" ${perms[k] ? "checked" : ""} /></label>`).join("")}
            </div>
            <h4 class="card-title" style="margin:12px 0 6px">${isTr ? "İşlem Güvenliği" : "Action Safety Gates"}</h4>
            <div class="perf-toggle-list" style="margin-top:4px">
              ${actPerms.map(([k, lbl]) => `<label class="perf-toggle-item"><span>${esc(lbl)}</span><input type="checkbox" class="ai-perm-chk" data-pkey="${k}" ${perms[k] ? "checked" : ""} /></label>`).join("")}
            </div>
            <button id="aiSavePermsBtn" class="btn btn-primary btn-sm" style="margin-top:12px" type="button">${isTr ? "Erişim & Güvenlik Ayarlarını Kaydet" : "Save Permissions"}</button>
          </div>

          <div class="card">
            <div class="card-head">
              <h3 class="card-title">${isTr ? "Şirket Bilgi Bankası (RAG Doküman Getirme)" : "Knowledge Base (RAG Retrieval)"}</h3>
              <span class="badge badge-info">${docs.length}</span>
            </div>
            <p class="status-note" style="margin-bottom:8px">${isTr ? "Not: Bu özellik model eğitimi (fine-tuning) değildir; sorulan soruyla eşleşen şirket metinlerini anahtar kelime ile getirip asistan bağlamına ekler." : "Note: This performs keyword-based Document Retrieval (RAG) at prompt time — it does not retrain or fine-tune external models."}</p>
            <div class="form-grid">
              <label>${isTr ? "Doküman Başlığı *" : "Document Title *"}<input id="aiDocTitle" type="text" placeholder="${isTr ? "Örn. Satış & İade Politikası" : "e.g. Refund & SLA Policy"}" /></label>
              <label>${isTr ? "Kategori" : "Category"}<input id="aiDocCat" type="text" value="SOP" /></label>
            </div>
            <label class="full-label">
              ${isTr ? "İçerik Metni *" : "Document Text *"}
              <textarea id="aiDocContent" rows="4" placeholder="${isTr ? "Politika, fiyat listesi özeti veya SSS metnini yapıştırın..." : "Paste SOP, pricing notes, or FAQ content..."}"></textarea>
            </label>
            <button id="aiAddDocBtn" class="btn btn-teal btn-sm" style="margin-top:8px" type="button">${isTr ? "+ Bilgi Bankası Dokümanı Ekle" : "+ Add Knowledge Doc"}</button>
            <div style="margin-top:12px">
              ${docs.length
                ? docs.map((d) => `<div class="approval-item">
                    <div>
                      <div class="approval-title">${esc(d.title)} <span class="badge badge-muted">${esc(d.category)}</span></div>
                      <div class="approval-meta">${d.char_len} ${isTr ? "karakter" : "chars"} &middot; ${esc(d.preview || "")}</div>
                    </div>
                    <button type="button" class="btn btn-danger btn-sm ai-del-doc" data-id="${d.id}">${isTr ? "Sil" : "Del"}</button>
                  </div>`).join("")
                : `<p class="approval-meta">${isTr ? "Henüz doküman eklenmedi." : "No documents added yet."}</p>`}
            </div>
          </div>
        </div>
      `;
    }

    root.innerHTML = `
      <div class="st-tabs" role="tablist">
        ${tabs.map((t) => `<button type="button" class="st-tab ${tab === t.id ? "active" : ""}" data-ai-tab="${t.id}">${esc(t.label)}</button>`).join("")}
      </div>
      <div class="st-panel">${panel}</div>
    `;

    root.querySelectorAll("[data-ai-tab]").forEach((btn) => {
      btn.onclick = () => { state.assistantTab = btn.dataset.aiTab; renderAssistant(root); };
    });

    if (tab === "chat") {
      const chatBox = $("aiChatStream");
      if (chatBox) chatBox.scrollTop = chatBox.scrollHeight;
      const sendPrompt = async (txt) => {
        const p = (txt != null ? txt : $("aiPromptInput").value).trim();
        if (!p) return;
        state.assistantChat.push({ role: "user", content: p });
        if ($("aiPromptInput")) $("aiPromptInput").value = "";
        renderAssistant(root);
        try {
          const res = await apiPost("/api/assistant/ask", {
            prompt: p,
            history: state.assistantChat.slice(-10),
            lang: currentLang(),
          });
          const metaLabel = res.engine === "local_ui_action"
            ? (isTr ? "Yerel Arayüz Kontrolü" : "Local UI Action")
            : (res.engine === "local_copilot" || res.engine === "local_privacy_copilot"
              ? (isTr ? "Yerel Veri Motoru (Özel)" : "Local Engine (Private)")
              : `${res.provider} / ${res.model}${res.latency_ms ? " · " + res.latency_ms + "ms" : ""}`);
          state.assistantChat.push({ role: "assistant", content: res.reply + (res.api_warning ? `\n\n[API Fallback: ${res.api_warning}]` : ""), meta: metaLabel });
          if (res.usage && state.assistantState) state.assistantState.usage = res.usage;
          if (Array.isArray(res.ui_effects) && res.ui_effects.length) {
            res.ui_effects.forEach((ef) => {
              if (!ef || !ef.type) return;
              if (ef.type === "set_theme" && (ef.value === "dark" || ef.value === "light")) applyTheme(ef.value);
              else if (ef.type === "set_lang" && (ef.value === "tr" || ef.value === "en") && window.FindixI18n) {
                window.FindixI18n.setLang(ef.value);
                applyDomI18n();
                updateChrome();
              } else if (ef.type === "set_sidebar") {
                const sh = $("appShell");
                if (sh) sh.classList.toggle("nav-collapsed", ef.value === "collapsed");
              } else if (ef.type === "navigate" && ef.value) {
                navigate(ef.value);
              }
            });
            showToast(res.reply, "success");
            return;
          }
          if (res.proposed_action) await loadAssistant(true);
          renderAssistant(root);
        } catch (err) {
          state.assistantChat.push({ role: "assistant", content: err.message, meta: "Limit / Error" });
          showToast(err.message, true);
          renderAssistant(root);
        }
      };
      $("aiSendBtn").onclick = () => sendPrompt();
      $("aiPromptInput").onkeydown = (ev) => {
        if (ev.key === "Enter") { ev.preventDefault(); sendPrompt(); }
      };
      $("aiClearChatBtn").onclick = () => { state.assistantChat = []; renderAssistant(root); };
      $("aiRefreshBtn").onclick = () => loadAssistant(false);
      root.querySelectorAll("[data-qprompt]").forEach((btn) => {
        btn.onclick = () => sendPrompt(btn.dataset.qprompt);
      });
      root.querySelectorAll(".ai-act-btn").forEach((btn) => {
        btn.onclick = async () => {
          try {
            const res = await apiPost("/api/assistant/actions/decide", { id: Number(btn.dataset.id), approve: btn.dataset.ok === "1" });
            if (state.assistantState) state.assistantState.actions = res.actions || [];
            if (res.tasks && state.bootstrap) state.bootstrap.tasks = res.tasks;
            if (res.open_task_count != null && state.bootstrap) state.bootstrap.open_task_count = res.open_task_count;
            if (res.leads && state.bootstrap) state.bootstrap.leads = res.leads;
            updateChrome();
            showToast(res.message || "OK", "success");
            renderAssistant(root);
          } catch (err) {
            showToast(err.message, true);
          }
        };
      });
    } else if (tab === "api") {
      $("aiProvSel").onchange = () => {
        const nextP = $("aiProvSel").value;
        const defM = (providers[nextP] && providers[nextP].default_model) || "";
        if (state.assistantState && state.assistantState.config) {
          state.assistantState.config.provider = nextP;
          state.assistantState.config.model = defM;
        }
        renderAssistant(root);
      };
      $("aiModelPreset").onchange = () => {
        $("aiModelCustom").value = $("aiModelPreset").value;
      };
      $("aiSaveCfgBtn").onclick = async () => {
        const pv = $("aiProvSel").value;
        const rawKey = $("aiApiKeyInp").value.trim();
        const body = {
          provider: pv,
          model: $("aiModelCustom").value.trim() || $("aiModelPreset").value,
          custom_endpoint: $("aiEndpointInp").value.trim(),
          local_only_privacy_mode: $("aiPrivacyMode") ? $("aiPrivacyMode").checked : false,
          limits: {
            max_tokens: Number($("aiMaxTok").value || 900),
            daily_request_limit: Number($("aiDayLim").value || 100),
            monthly_request_limit: Number($("aiMonLim").value || 2000),
            monthly_token_limit: Number($("aiMonTok").value || 1500000),
            monthly_budget_usd: Number($("aiBudget").value || 0),
          },
        };
        if (rawKey) body.provider_keys = { [pv]: rawKey };
        try {
          const res = await apiPost("/api/assistant/config", body);
          state.assistantState.config = res.config;
          showToast(isTr ? "AI API ve limit ayarları kaydedildi." : "AI API & quota settings saved.", "success");
          renderAssistant(root);
        } catch (err) { showToast(err.message, true); }
      };
      $("aiTestConnBtn").onclick = async () => {
        try {
          const res = await apiPost("/api/assistant/test", {
            provider: $("aiProvSel").value,
            model: $("aiModelCustom").value.trim(),
            api_key: $("aiApiKeyInp").value.trim(),
          });
          state.assistantLastTest = { ok: true, message: res.message };
          if (res.usage) state.assistantState.usage = res.usage;
          showToast(res.message, "success");
          renderAssistant(root);
        } catch (err) {
          state.assistantLastTest = { ok: false, message: err.message };
          showToast(err.message, true);
          renderAssistant(root);
        }
      };
    } else if (tab === "persona") {
      $("aiResetPromptBtn").onclick = async () => {
        try {
          const res = await apiPost("/api/assistant/config", { reset_system_prompt: true });
          state.assistantState.config = res.config;
          showToast(isTr ? "Sistem promptu varsayılana döndürüldü." : "System prompt reset to default.", "success");
          renderAssistant(root);
        } catch (err) { showToast(err.message, true); }
      };
      $("aiSavePersonaBtn").onclick = async () => {
        try {
          const res = await apiPost("/api/assistant/config", {
            persona: {
              sector: $("aiSectorSel").value,
              assistant_role: $("aiRoleInp").value,
              language_pref: $("aiLangSel").value,
              business_info: $("aiBizInfo").value,
              system_prompt: $("aiSysPrompt").value,
              working_rules: $("aiWorkRules").value,
              forbidden_actions: $("aiForbidRules").value,
            },
          });
          state.assistantState.config = res.config;
          showToast(isTr ? "Sektör ve sistem promptu kaydedildi." : "Persona & system prompt saved.", "success");
          renderAssistant(root);
        } catch (err) { showToast(err.message, true); }
      };
    } else {
      $("aiSavePermsBtn").onclick = async () => {
        const nextPerms = {};
        root.querySelectorAll(".ai-perm-chk").forEach((ch) => { nextPerms[ch.dataset.pkey] = ch.checked; });
        try {
          const res = await apiPost("/api/assistant/config", { permissions: nextPerms });
          state.assistantState.config = res.config;
          showToast(isTr ? "Asistan veri erişim ve güvenlik yetkileri kaydedildi." : "Assistant permissions saved.", "success");
        } catch (err) { showToast(err.message, true); }
      };
      $("aiAddDocBtn").onclick = async () => {
        try {
          const res = await apiPost("/api/assistant/docs", {
            title: $("aiDocTitle").value,
            category: $("aiDocCat").value,
            content: $("aiDocContent").value,
          });
          state.assistantState.documents = res.documents || [];
          showToast(isTr ? "Bilgi bankası dokümanı eklendi." : "Knowledge document added.", "success");
          renderAssistant(root);
        } catch (err) { showToast(err.message, true); }
      };
      root.querySelectorAll(".ai-del-doc").forEach((btn) => {
        btn.onclick = async () => {
          try {
            const res = await apiPost("/api/assistant/docs/delete", { id: Number(btn.dataset.id) });
            state.assistantState.documents = res.documents || [];
            renderAssistant(root);
          } catch (err) { showToast(err.message, true); }
        };
      });
    }
  }

  // ── 13b. Integrations Catalog, Dedicated API Modal & Webhook Tester ──
  function openIntegrationModal(item) {
    const isTr = currentLang() === "tr";
    const dlg = $("integrationDialog");
    if (!dlg || !item) return;
    const statuses = (state.bootstrap && state.bootstrap.integration_statuses) || {};
    const st = statuses[item.id] || {};
    const fields = item.credential_fields || [];
    state.activeIntegration = item;

    $("intDialogTitle").textContent = item.name;
    $("intDialogSub").textContent = `${item.protocol || ""} — ${isTr ? (item.summary_tr || item.summary_en) : item.summary_en}`;
    const closeIntBtn = $("btnCloseInt");
    if (closeIntBtn) {
      const closeLbl = isTr ? "Kapat" : "Close";
      closeIntBtn.setAttribute("aria-label", closeLbl);
      closeIntBtn.setAttribute("title", closeLbl);
    }
    $("btnTestInt").textContent = isTr ? "Bağlantıyı Test Et" : "Test Connection";
    $("btnSaveInt").textContent = isTr ? "Kaydet" : "Save";
    $("intDialogFeedback").style.display = "none";

    $("intDialogStatusBar").innerHTML = `
      <span>${isTr ? "Durum:" : "Status:"} <strong>${st.configured ? (isTr ? "Yapılandırıldı" : "Configured") : (isTr ? "Henüz kurulmadı" : "Not configured")}</strong>${st.hint ? ` (${esc(st.hint)})` : ""}</span>
      <span class="approval-meta">${isTr ? "Bilgiler yalnızca bu bilgisayarda yerel olarak saklanır, GitHub'a gönderilmez." : "Stored locally on this computer only, never pushed to GitHub."}</span>
    `;

    $("intDialogFields").innerHTML = fields.map((f) => {
      const label = isTr ? (f.label_tr || f.label_en) : (f.label_en || f.label_tr);
      const val = f.type === "password" ? "" : (st[f.key] != null && st[f.key] !== "" ? String(st[f.key]) : (f.default || ""));
      if (f.type === "select") {
        const opts = (f.options || []).map(([ov, ol]) => `<option value="${esc(ov)}">${esc(ol)}</option>`).join("");
        return `<label>${esc(label)}<select class="int-cred-inp" data-key="${esc(f.key)}">${opts}</select></label>`;
      }
      const isSecretSet = f.key === "webhook_url" ? !!st.webhook_url_set : !!st.configured;
      const ph = f.type === "password" && isSecretSet ? (isTr ? "Kayıtlı — değiştirmek için yeni değer girin" : "Saved — enter new value to replace") : (f.placeholder || "");
      return `<label>${esc(label)}<input class="int-cred-inp" data-key="${esc(f.key)}" type="${esc(f.type || "text")}" value="${esc(val)}" placeholder="${esc(ph)}" autocomplete="off" /></label>`;
    }).join("") || `<p class="status-note">${isTr ? "Bu bağlayıcı için ek anahtar gerekmiyor." : "No extra credentials required."}</p>`;

    // Dynamic role -> model sync for OpenRouter AI providers
    const roleSel = $("intDialogFields").querySelector('[data-key="ai_role"]');
    const modelInp = $("intDialogFields").querySelector('[data-key="model"]');
    if (roleSel && modelInp && st.role_models) {
      roleSel.onchange = () => {
        const rm = st.role_models[roleSel.value];
        if (rm && !modelInp.dataset.userEdited) modelInp.value = rm;
      };
      modelInp.oninput = () => { modelInp.dataset.userEdited = "1"; };
    }

    if (!dlg.open) dlg.showModal();
  }

  function collectIntegrationFields() {
    const out = {};
    document.querySelectorAll(".int-cred-inp").forEach((el) => {
      out[el.dataset.key] = el.value || "";
    });
    return out;
  }

  const INT_LOGOS = {
    zoho_mail: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2.5"></rect><path d="m3 7 9 6 9-6"></path><path d="M8 14h3"></path></svg>`,
    google_gmail: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"></rect><path d="M3 19V7l9 6 9-6v12"></path></svg>`,
    office365: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><rect x="3" y="3" width="8" height="8" rx="1"></rect><rect x="13" y="3" width="8" height="8" rx="1"></rect><rect x="3" y="13" width="8" height="8" rx="1"></rect><rect x="13" y="13" width="8" height="8" rx="1"></rect></svg>`,
    chatgpt: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round"><polygon points="12 2.5 20.5 7.5 20.5 16.5 12 21.5 3.5 16.5 3.5 7.5"></polygon><polygon points="12 7 16.5 9.5 16.5 14.5 12 17 7.5 14.5 7.5 9.5"></polygon></svg>`,
    claude: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M12 3v18"></path><path d="M4.2 7.5 19.8 16.5"></path><path d="M19.8 7.5 4.2 16.5"></path><circle cx="12" cy="12" r="2.2" fill="currentColor" stroke="none"></circle></svg>`,
    gemini: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2c.7 5.2 4.8 9.3 10 10-5.2.7-9.3 4.8-10 10-.7-5.2-4.8-9.3-10-10 5.2-.7 9.3-4.8 10-10z"></path></svg>`,
    deepseek: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 13c2.5-4.5 6.5-6.5 10.5-5 2.5.9 4.2 2.8 5.5 5 1 .4 2 .1 2.5-.5"></path><path d="M4 16.5c3.5 2 8.5 2 13-.5"></path><circle cx="14.5" cy="11.5" r="1" fill="currentColor" stroke="none"></circle></svg>`,
    grok: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="8.5"></circle><path d="M7.5 16.5 16.5 7.5"></path></svg>`,
    perplexity: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round"><path d="M12 3v18"></path><path d="M6 5l6 6 6-6"></path><path d="M6 19l6-6 6 6"></path><rect x="4" y="9" width="16" height="6" rx="1"></rect></svg>`,
    logo_erp: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 21 8v8l-9 5-9-5V8z"></path><path d="M9 8v8h6"></path></svg>`,
    trendyol: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M6 7v7a2.5 2.5 0 0 0 2.5 2.5H10"></path><path d="M4 10h5"></path><path d="M13 10l2.8 6.5"></path><path d="M20 10l-4.2 9.5a2 2 0 0 1-1.8 1.2"></path></svg>`,
    hepsiburada: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6v12"></path><path d="M4 12h4.5a1.5 1.5 0 0 1 1.5 1.5V18"></path><path d="M13.5 6v12"></path><path d="M13.5 12h3.5a2.5 2.5 0 0 1 0 5h-3.5z"></path></svg>`,
    n11: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 17v-5.5a2.5 2.5 0 0 1 5 0V17"></path><path d="M13 10l2-2v9"></path><path d="M18.5 10l2-2v9"></path></svg>`,
    shopier: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8h12l1 12H5z"></path><path d="M9 8V6a3 3 0 0 1 6 0v2"></path><path d="M10 13.5c0-1 4-1 4 .5s-4 1-4 2.5 4 1 4 .5"></path></svg>`,
    whatsapp: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11.5a8 8 0 0 1-11.8 7l-4.2 1.2 1.2-4A8 8 0 1 1 20 11.5z"></path><path d="M9.5 9.2c.4 2.3 2.5 4.4 4.8 4.8"></path></svg>`,
    woocommerce: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h16a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H9l-5 3v-3H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z"></path><path d="M7.5 10 9 14l2.2-3 2.2 3L15.5 10"></path></svg>`,
    slack: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M8 4v12"></path><path d="M16 8v12"></path><path d="M4 16h12"></path><path d="M8 8h12"></path></svg>`,
    teams: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="6" width="11" height="12" rx="2"></rect><path d="M6.5 10h4M8.5 10v5"></path><circle cx="17.5" cy="9" r="2.2"></circle><path d="M16 14h4v3a1.5 1.5 0 0 1-1.5 1.5H16"></path></svg>`,
    meta: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 14c0-3 2-5.5 4.5-5.5 2.8 0 4.5 3.5 4 3.5s1.2-3.5 4-3.5c2.5 0 4.5 2.5 4.5 5.5 0 2.2-1.5 3.5-3.2 3.5-2.1 0-3.5-2-5.3-5-1.8 3-3.2 5-5.3 5-1.7 0-3.2-1.3-3.2-3.5z"></path></svg>`,
    stripe: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="3"></rect><path d="M14.5 9.2c-.6-.7-1.6-1-2.7-1-1.5 0-2.5.8-2.5 1.9 0 2.6 5.2 1.6 5.2 4.3 0 1.2-1.1 2-2.8 2-1.2 0-2.2-.4-2.9-1.1"></path></svg>`,
  };

  const INT_LOGO_TONES = {
    zoho_mail: "tone-sky",
    google_gmail: "tone-rose",
    office365: "tone-blue",
    chatgpt: "tone-mint",
    claude: "tone-slate",
    gemini: "tone-indigo",
    deepseek: "tone-sky",
    grok: "tone-mono",
    perplexity: "tone-teal",
    logo_erp: "tone-indigo",
    trendyol: "tone-slate",
    hepsiburada: "tone-plum",
    n11: "tone-blue",
    shopier: "tone-mint",
    whatsapp: "tone-teal",
    woocommerce: "tone-plum",
    slack: "tone-indigo",
    teams: "tone-blue",
    meta: "tone-sky",
    stripe: "tone-indigo",
  };

  const REAL_INT_LOGO_IDS = new Set([
    "chatgpt", "claude", "deepseek", "gemini", "google_gmail",
    "grok", "hepsiburada", "logo_erp", "meta", "n11",
    "office365", "perplexity", "shopier", "slack", "stripe",
    "teams", "trendyol", "whatsapp", "woocommerce", "zoho_mail",
  ]);

  function renderIntLogo(id) {
    const cleanId = String(id || "").trim().toLowerCase();
    if (REAL_INT_LOGO_IDS.has(cleanId)) {
      return `<span class="int-logo-tile img-tile" aria-hidden="true"><img src="/api/integration-logo/${encodeURIComponent(cleanId)}.png?v=642" data-int-id="${esc(cleanId)}" alt="" width="28" height="28" loading="eager" decoding="async" /></span>`;
    }
    const svg = INT_LOGOS[id] || `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="4" y="4" width="16" height="16" rx="3"></rect><circle cx="12" cy="12" r="3"></circle></svg>`;
    const tone = INT_LOGO_TONES[id] || "tone-mono";
    return `<span class="int-logo-tile ${tone}" aria-hidden="true">${svg}</span>`;
  }

  function renderIntegrations(root) {
    const cat = (state.bootstrap && state.bootstrap.integrations_catalog) || { counts: { total: 0, ready: 0, bridge: 0, enterprise: 0 }, items: [] };
    const statuses = (state.bootstrap && state.bootstrap.integration_statuses) || {};
    const counts = cat.counts || {};
    const allItems = cat.items || [];
    const isEnabled = (id) => {
      const st = statuses[id];
      return st == null || st.enabled !== false;
    };
    const enabledCount = allItems.filter((it) => isEnabled(it.id)).length;
    const disabledCount = allItems.length - enabledCount;
    const items = allItems.filter((it) => {
      if (state.intTier === "all") return true;
      if (state.intTier === "enabled") return isEnabled(it.id);
      if (state.intTier === "disabled") return !isEnabled(it.id);
      return it.tier === state.intTier;
    });
    const isTr = currentLang() === "tr";

    const catLabel = (c) => {
      const m = {
        mail: isTr ? "E-posta" : "Email",
        ai: isTr ? "Yapay Zeka" : "AI Model",
        erp: "ERP",
        messaging: isTr ? "Mesajlaşma" : "Messaging",
        marketing: isTr ? "Pazarlama" : "Marketing",
        payments: isTr ? "Ödeme" : "Payments",
      };
      return m[String(c || "").toLowerCase()] || String(c || "");
    };
    const connectedCount = Object.values(statuses).filter((s) => s && s.configured && s.enabled !== false).length;
    const tierClass = (tier) => (tier === "ready" ? "badge-ok" : tier === "bridge" ? "badge-info" : "badge-muted");
    const tierLabel = (tier) => (tier === "ready" ? tr("tier_ready", "Ready") : tier === "bridge" ? tr("tier_bridge", "Webhook / Bridge") : tr("tier_enterprise", "Enterprise / Closed"));

    root.innerHTML = `
      <div class="int-summary-row int-summary-4">
        <div class="kpi-card"><div class="kpi-label">${esc(tr("int_filter_all", "All"))}</div><div class="kpi-value">${counts.total || 0}</div></div>
        <div class="kpi-card"><div class="kpi-label">${esc(tr("int_filter_enabled", "Enabled"))}</div><div class="kpi-value">${enabledCount}</div></div>
        <div class="kpi-card"><div class="kpi-label">${esc(isTr ? "Bağlı / Kayıtlı" : "Configured")}</div><div class="kpi-value int-val-accent">${connectedCount}</div></div>
        <div class="kpi-card"><div class="kpi-label">${esc(tr("int_filter_disabled", "Disabled"))}</div><div class="kpi-value">${disabledCount}</div></div>
      </div>

      <div class="card">
        <div class="card-head int-card-header-bar">
          <div style="min-width:0;flex:1 1 280px">
            <h3 class="card-title">${esc(tr("int_title", "Integrations Catalog"))}</h3>
            <p class="status-note" style="margin:4px 0 0">${esc(tr("int_subtitle", ""))}</p>
          </div>
          <div class="segmented int-filter-group">
            <button type="button" class="int-tier-btn ${state.intTier === "all" ? "active" : ""}" data-tier="all">${esc(tr("int_filter_all", "All"))} (${allItems.length})</button>
            <button type="button" class="int-tier-btn ${state.intTier === "enabled" ? "active" : ""}" data-tier="enabled">${esc(tr("int_filter_enabled", "Enabled"))} (${enabledCount})</button>
            <button type="button" class="int-tier-btn ${state.intTier === "disabled" ? "active" : ""}" data-tier="disabled">${esc(tr("int_filter_disabled", "Disabled"))} (${disabledCount})</button>
            <button type="button" class="int-tier-btn ${state.intTier === "ready" ? "active" : ""}" data-tier="ready">${esc(tr("int_filter_ready", "Ready"))}</button>
            <button type="button" class="int-tier-btn ${state.intTier === "bridge" ? "active" : ""}" data-tier="bridge">${esc(tr("int_filter_bridge", "Webhook"))}</button>
          </div>
        </div>
        <div class="hook-explainer">
          <strong>${esc(tr("int_hook_title", "What is a Hook (Webhook)?"))}</strong> ${esc(tr("int_hook_body", ""))}
        </div>
        <div class="int-grid">
          ${items
            .map((it) => {
              const st = statuses[it.id] || {};
              const on = isEnabled(it.id);
              const badgeTxt = !on ? tr("int_disable_label", "Disabled") : (st.configured ? tr("int_connected", "Connected") : tierLabel(it.tier));
              const badgeCls = !on ? "badge-muted" : (st.configured ? "badge-ok" : tierClass(it.tier));
              return `<div class="int-card${on ? "" : " is-disabled"}">
                <div class="int-card-head">
                  <div class="int-brand-row">
                    ${renderIntLogo(it.id)}
                    <div class="int-title-stack">
                      <div class="int-name">${esc(it.name)}</div>
                      <div class="int-proto">${esc(it.protocol || "")}</div>
                    </div>
                  </div>
                  <div class="int-head-controls">
                    <span class="badge int-status-lbl ${badgeCls}">${esc(badgeTxt)}</span>
                    <button type="button" class="fx-switch int-toggle-btn ${on ? "is-on" : ""}" role="switch" aria-checked="${on ? "true" : "false"}" aria-label="${esc(it.name)} ${on ? tr("int_disable_label", "Disable") : tr("int_install_btn", "Enable")}" data-id="${esc(it.id)}" data-enabled="${on ? "1" : "0"}"><span class="fx-switch-thumb"></span></button>
                  </div>
                </div>
                <div class="int-desc">${esc(isTr ? (it.summary_tr || it.summary_en) : it.summary_en)}</div>
                <div class="int-card-foot">
                  <span class="approval-meta">${!on ? esc(tr("int_disable_label", "Disabled")) : (st.configured ? esc(st.hint || tr("int_connected", "Connected")) : (it.open_model ? (isTr ? "Açık / Yerel Uyumlu" : "Open / Local Ready") : esc(catLabel(it.category))))}</span>
                  <div class="int-foot-actions">
                    <button type="button" class="btn ${on ? "btn-primary" : "btn-secondary"} btn-sm int-cfg-btn" data-id="${esc(it.id)}" ${on ? "" : "disabled"}>${esc(tr("int_configure", "Configure API"))}</button>
                    ${on && it.setup_view && it.setup_view !== "integrations" && it.setup_view !== "settings"
                      ? `<button type="button" class="btn btn-secondary btn-sm int-go-btn" data-view="${esc(it.setup_view)}">${isTr ? "Panele Git" : "Open"}</button>`
                      : ""}
                  </div>
                </div>
              </div>`;
            })
            .join("") || `<div class="empty-box" style="grid-column:1/-1">${isTr ? "Bu filtrede entegrasyon bulunamadı." : "No integrations match this filter."}</div>`}
        </div>
      </div>

      <div class="card" style="margin-top:16px">
        <div class="card-head">
          <h3 class="card-title">${esc(tr("int_webhook_title", "Slack / Microsoft Teams / Webhook Ping"))}</h3>
        </div>
        <p class="status-note" style="margin-bottom:10px">${esc(tr("int_webhook_note", ""))}</p>
        <div class="form-grid">
          <label>${isTr ? "Hedef Kaynak" : "Target Channel"}
            <select id="intWebhookChannel">
              <option value="">${isTr ? "Özel URL (aşağıya girin)" : "Custom URL (enter below)"}</option>
              ${(statuses.slack && statuses.slack.webhook_url_set) ? `<option value="slack">Slack (${isTr ? "kayıtlı webhook" : "saved webhook"})</option>` : ""}
              ${(statuses.teams && statuses.teams.webhook_url_set) ? `<option value="teams">Microsoft Teams (${isTr ? "kayıtlı webhook" : "saved webhook"})</option>` : ""}
            </select>
          </label>
          <label>Webhook URL<input id="intWebhookUrl" type="url" placeholder="https://hooks.slack.com/services/..." /></label>
          <label>${isTr ? "Test Mesajı" : "Message"}<input id="intWebhookMsg" type="text" value="Findix365 test alert: CRM &amp; team link verified." /></label>
        </div>
        <div class="toolbar-row" style="margin-top:8px">
          <button id="intWebhookSendBtn" class="btn btn-primary btn-sm" type="button">${esc(tr("int_webhook_btn", "Send Test Ping"))}</button>
          <span id="intWebhookStatus" class="status-note"></span>
        </div>
      </div>
    `;

    root.querySelectorAll(".int-logo-tile.img-tile img").forEach((img) => {
      const swapToSvg = () => {
        const cid = img.dataset.intId || "";
        const tile = img.parentElement;
        if (!tile) return;
        const svg = INT_LOGOS[cid] || `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="4" y="4" width="16" height="16" rx="3"></rect><circle cx="12" cy="12" r="3"></circle></svg>`;
        const tone = INT_LOGO_TONES[cid] || "tone-mono";
        tile.className = `int-logo-tile ${tone}`;
        tile.innerHTML = svg;
      };
      img.addEventListener("error", swapToSvg, { once: true });
      if (img.complete && img.naturalWidth === 0) swapToSvg();
    });

    root.querySelectorAll(".int-tier-btn").forEach((b) => {
      b.onclick = () => {
        state.intTier = b.dataset.tier;
        renderIntegrations(root);
      };
    });
    root.querySelectorAll(".int-toggle-btn").forEach((btn) => {
      btn.onclick = async () => {
        const cid = btn.dataset.id;
        const nextEnabled = btn.dataset.enabled !== "1";
        btn.disabled = true;
        try {
          const res = await apiPost("/api/integrations/toggle", { id: cid, enabled: nextEnabled });
          if (state.bootstrap && res.integration_statuses) {
            state.bootstrap.integration_statuses = res.integration_statuses;
          }
          const picked = allItems.find((x) => x.id === cid);
          const nm = picked ? picked.name : cid;
          showToast(`${nm} ${nextEnabled ? tr("int_toggle_on_toast", "enabled.") : tr("int_toggle_off_toast", "disabled.")}`, "success");
          renderIntegrations(root);
        } catch (err) {
          btn.disabled = false;
          showToast(err.message, true);
        }
      };
    });
    root.querySelectorAll(".int-cfg-btn").forEach((b) => {
      b.onclick = () => {
        const picked = allItems.find((x) => x.id === b.dataset.id);
        if (picked) openIntegrationModal(picked);
      };
    });
    root.querySelectorAll(".int-go-btn").forEach((b) => {
      b.onclick = () => navigate(b.dataset.view);
    });
    $("intWebhookSendBtn").onclick = async () => {
      const chId = ($("intWebhookChannel") ? $("intWebhookChannel").value : "").trim();
      const url = ($("intWebhookUrl").value || "").trim();
      const msg = ($("intWebhookMsg").value || "").trim();
      if (!url && !chId) {
        showToast(isTr ? "Önce bir HTTPS webhook adresi girin veya kayıtlı kanal seçin." : "Enter an HTTPS webhook URL or select a saved channel first.", true);
        return;
      }
      const btn = $("intWebhookSendBtn");
      btn.disabled = true;
      $("intWebhookStatus").textContent = isTr ? "Gönderiliyor..." : "Sending...";
      try {
        const res = await apiPost("/api/integrations/webhook-test", { channel_id: chId, url, message: msg });
        $("intWebhookStatus").textContent = res.message || "OK";
        showToast(res.message || "Webhook ping succeeded.", "success");
      } catch (e) {
        $("intWebhookStatus").textContent = e.message;
        showToast(e.message, true);
      } finally {
        btn.disabled = false;
      }
    };
  }

  // ── 13b. Modular Enterprise ERP Suite ───────────────────────
  function renderErp(root) {
    const isTr = currentLang() === "tr";
    const bs = state.bootstrap || {};
    const invItems = (bs.inventory && bs.inventory.items) || [];
    const quotes = bs.quotes || [];
    const tab = state.erpTab || "overview";

    const fmtMoney = (n, cur) => {
      const sym = cur === "USD" ? "$" : cur === "EUR" ? "€" : "₺";
      return `${Number(n || 0).toLocaleString(isTr ? "tr-TR" : "en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${sym}`;
    };

    const loadErp = async () => {
      try {
        state.erpData = await apiGet("/api/erp/summary");
        if (state.view === "erp") renderErp(root);
      } catch (e) {
        showToast(e.message, true);
      }
    };

    if (!state.erpData) {
      root.innerHTML = `<div class="card"><p class="status-note">${isTr ? "ERP verileri yükleniyor..." : "Loading ERP suite..."}</p></div>`;
      loadErp();
      return;
    }

    const d = state.erpData;
    const k = d.kpis || {};
    const tabs = [
      { id: "overview", label: isTr ? "ERP Özeti" : "ERP Overview" },
      { id: "parties", label: isTr ? "Cari & Tedarikçi" : "Accounts & Vendors" },
      { id: "po", label: isTr ? "Satın Alma" : "Procurement" },
      { id: "invoices", label: isTr ? "Faturalar" : "Invoices" },
      { id: "finance", label: isTr ? "Finans & Kasa" : "Finance & Cashbook" },
      { id: "hr_prod", label: isTr ? "İK & Üretim" : "HR & Production" },
    ];

    let panel = "";
    if (tab === "overview") {
      panel = `
        <div class="perf-kpi-grid">
          <div class="perf-kpi-card"><div class="perf-kpi-label">${isTr ? "Net Kasa" : "Net Cash"}</div><div class="perf-kpi-val">${fmtMoney(k.net_cash)}</div><div class="perf-kpi-sub">${isTr ? "Gelir" : "In"}: ${fmtMoney(k.total_income)} &middot; ${isTr ? "Gider" : "Out"}: ${fmtMoney(k.total_expense)}</div></div>
          <div class="perf-kpi-card"><div class="perf-kpi-label">${isTr ? "Bekleyen Alacak" : "Open Receivables"}</div><div class="perf-kpi-val">${fmtMoney(k.open_receivables)}</div><div class="perf-kpi-sub">${k.invoices_count || 0} ${isTr ? "fatura" : "invoices"}</div></div>
          <div class="perf-kpi-card"><div class="perf-kpi-label">${isTr ? "Açık Satın Alma" : "Open POs"}</div><div class="perf-kpi-val">${k.open_pos || 0}</div><div class="perf-kpi-sub">${fmtMoney(k.open_payables)} ${isTr ? "borç" : "payable"}</div></div>
          <div class="perf-kpi-card"><div class="perf-kpi-label">${isTr ? "Aktif Personel / Üretim" : "Staff / Work Orders"}</div><div class="perf-kpi-val">${k.active_employees || 0} / ${k.open_work_orders || 0}</div><div class="perf-kpi-sub">${isTr ? "Aylık bordro" : "Payroll"}: ${fmtMoney(k.monthly_payroll)}</div></div>
        </div>
        <div class="grid-2">
          <div class="card">
            <div class="card-head"><h3 class="card-title">${isTr ? "Kurumsal ERP Modülleri" : "Enterprise ERP Modules"}</h3><span class="badge badge-ok">${isTr ? "Geliştirilmeye Açık Çekirdek" : "Extensible Core"}</span></div>
            <div class="kv-list">
              <div class="kv-key">${isTr ? "Cari Hesaplar" : "Accounts & Vendors"}</div><div class="kv-val">${k.parties_count || 0} ${isTr ? "kayıt (VKN, IBAN, vade, limit)" : "records"}</div>
              <div class="kv-key">${isTr ? "Satın Alma (PO)" : "Procurement (PO)"}</div><div class="kv-val">${isTr ? "Mal kabul → otomatik stok + gider kaydı" : "Goods receipt -> stock + expense"}</div>
              <div class="kv-key">${isTr ? "Faturalar" : "Invoices"}</div><div class="kv-val">${isTr ? "Tekliften tek tıkla fatura → tahsilat kasaya işlenir" : "Quote to invoice -> cashbook"}</div>
              <div class="kv-key">${isTr ? "Finans & Kasa" : "Finance & Cashbook"}</div><div class="kv-val">${(d.finance_entries || []).length} ${isTr ? "hareket · CSV dışa aktarım" : "entries · CSV export"}</div>
              <div class="kv-key">${isTr ? "İK & Bordro" : "HR & Payroll"}</div><div class="kv-val">${k.active_employees || 0} ${isTr ? "personel · izin & maaş gideri" : "staff · leave & payroll"}</div>
              <div class="kv-key">${isTr ? "Üretim / İş Emri" : "Production / WO"}</div><div class="kv-val">${k.open_work_orders || 0} ${isTr ? "açık emir · tamamla → mamul stok girişi" : "open · complete -> stock in"}</div>
            </div>
          </div>
          <div class="card">
            <div class="card-head"><h3 class="card-title">${isTr ? "Son Finans Hareketleri" : "Recent Cashbook Entries"}</h3><button type="button" class="btn btn-secondary btn-sm" id="erpGoFinBtn">${isTr ? "Tümünü Gör" : "View All"}</button></div>
            ${(d.finance_entries || []).slice(0, 6).length ? `<div class="table-wrap"><table class="op-table"><thead><tr><th>${isTr ? "Tarih" : "Date"}</th><th>${isTr ? "Kategori" : "Category"}</th><th>${isTr ? "Tutar" : "Amount"}</th></tr></thead><tbody>${(d.finance_entries || []).slice(0, 6).map((f) => `<tr><td>${esc(f.entry_date)}</td><td>${esc(f.category)}</td><td><span class="badge ${f.entry_type === "income" ? "badge-ok" : "badge-danger"}">${f.entry_type === "income" ? "+" : "-"}${fmtMoney(f.amount, f.currency)}</span></td></tr>`).join("")}</tbody></table></div>` : `<div class="empty-box">${isTr ? "Henüz kasa hareketi yok. Fatura ödeyin, mal kabul yapın veya Finans sekmesinden ekleyin." : "No cashbook entries yet."}</div>`}
          </div>
        </div>`;
    } else if (tab === "parties") {
      panel = `
        <div class="card" style="margin-bottom:14px">
          <div class="card-head"><h3 class="card-title">${isTr ? "Yeni Cari / Tedarikçi Kartı" : "New Customer / Vendor Account"}</h3></div>
          <div class="team-assign-grid">
            <label>${isTr ? "Ünvan *" : "Name *"}<input id="erpPName" type="text" placeholder="${isTr ? "Örn. Atlas Makina A.Ş." : "Acme Supplies Ltd"}" /></label>
            <label>${isTr ? "Tür" : "Type"}<select id="erpPType"><option value="customer">${isTr ? "Müşteri" : "Customer"}</option><option value="supplier">${isTr ? "Tedarikçi" : "Supplier"}</option><option value="both">${isTr ? "Müşteri + Tedarikçi" : "Both"}</option></select></label>
            <label>${isTr ? "Vergi No / VKN" : "Tax ID"}<input id="erpPTax" type="text" placeholder="1234567890" /></label>
            <label>${isTr ? "Vade (Gün)" : "Payment Terms (Days)"}<input id="erpPTerms" type="number" value="30" /></label>
            <label>${isTr ? "Telefon" : "Phone"}<input id="erpPPhone" type="text" /></label>
            <label>${isTr ? "E-posta" : "Email"}<input id="erpPMail" type="email" /></label>
            <label>IBAN<input id="erpPIban" type="text" /></label>
            <div style="display:flex;align-items:flex-end"><button id="erpPAddBtn" class="btn btn-primary" style="width:100%" type="button">${isTr ? "+ Cari Kaydet" : "+ Save Account"}</button></div>
          </div>
        </div>
        <div class="card"><div class="table-wrap"><table class="op-table"><thead><tr><th>${isTr ? "Kod" : "Code"}</th><th>${isTr ? "Ünvan" : "Name"}</th><th>${isTr ? "Tür" : "Type"}</th><th>VKN</th><th>${isTr ? "Vade" : "Terms"}</th><th>${isTr ? "İşlem" : "Action"}</th></tr></thead><tbody>
          ${(d.parties || []).map((p) => `<tr><td>${esc(p.code)}</td><td><strong>${esc(p.name)}</strong><br/><span class="approval-meta">${esc(p.email || p.phone || "")}</span></td><td><span class="badge badge-info">${p.party_type === "supplier" ? (isTr ? "Tedarikçi" : "Vendor") : p.party_type === "both" ? (isTr ? "Her İkisi" : "Both") : (isTr ? "Müşteri" : "Customer")}</span></td><td>${esc(p.tax_id || "-")}</td><td>${p.payment_terms_days || 0}g</td><td><button type="button" class="btn btn-danger btn-sm erp-del-party" data-id="${p.id}">${isTr ? "Sil" : "Del"}</button></td></tr>`).join("") || `<tr><td colspan="6">${isTr ? "Kayıtlı cari hesap yok." : "No accounts yet."}</td></tr>`}
        </tbody></table></div></div>`;
    } else if (tab === "po") {
      panel = `
        <div class="card" style="margin-bottom:14px">
          <div class="card-head"><h3 class="card-title">${isTr ? "Yeni Satın Alma Siparişi (PO)" : "New Purchase Order (PO)"}</h3><span class="approval-meta">${isTr ? "Mal kabul yapıldığında stok otomatik artar ve gidere işlenir." : "Receiving increments stock and logs expense."}</span></div>
          <div class="team-assign-grid">
            <label>${isTr ? "Tedarikçi *" : "Supplier *"}<input id="erpPoSup" type="text" placeholder="${isTr ? "Tedarikçi firma" : "Vendor name"}" /></label>
            <label>${isTr ? "Stok SKU (opsiyonel)" : "SKU (optional)"}<select id="erpPoSku"><option value="">--</option>${invItems.map((it) => `<option value="${esc(it.sku)}">${esc(it.sku)} — ${esc(it.name)}</option>`).join("")}</select></label>
            <label>${isTr ? "Ürün / Malzeme *" : "Item *"}<input id="erpPoItem" type="text" /></label>
            <label>${isTr ? "Adet" : "Qty"}<input id="erpPoQty" type="number" min="1" value="10" /></label>
            <label>${isTr ? "Birim Maliyet" : "Unit Cost"}<input id="erpPoCost" type="number" step="0.01" value="0" /></label>
            <label>${isTr ? "KDV %" : "VAT %"}<input id="erpPoVat" type="number" value="20" /></label>
            <label>${isTr ? "Termin Tarihi" : "Expected Date"}<input id="erpPoDate" type="date" /></label>
            <div style="display:flex;align-items:flex-end"><button id="erpPoAddBtn" class="btn btn-primary" style="width:100%" type="button">${isTr ? "+ PO Oluştur" : "+ Create PO"}</button></div>
          </div>
        </div>
        <div class="card"><div class="table-wrap"><table class="op-table"><thead><tr><th>PO No</th><th>${isTr ? "Tedarikçi" : "Supplier"}</th><th>${isTr ? "Ürün / SKU" : "Item / SKU"}</th><th>${isTr ? "Adet" : "Qty"}</th><th>${isTr ? "Toplam" : "Total"}</th><th>${isTr ? "Durum" : "Status"}</th><th>${isTr ? "İşlem" : "Action"}</th></tr></thead><tbody>
          ${(d.purchase_orders || []).map((p) => `<tr><td>${esc(p.po_no)}</td><td>${esc(p.supplier_name)}</td><td><strong>${esc(p.item_name)}</strong>${p.sku ? ` <span class="approval-meta">(${esc(p.sku)})</span>` : ""}</td><td>${p.qty}</td><td>${fmtMoney(p.total_amount, p.currency)}</td><td><span class="badge ${p.status === "Teslim Alindi" ? "badge-ok" : "badge-info"}">${p.status === "Teslim Alindi" ? (isTr ? "Teslim Alındı" : "Received") : (isTr ? "Siparişte" : "Ordered")}</span></td><td><div style="display:flex;gap:4px">${p.status !== "Teslim Alindi" ? `<button type="button" class="btn btn-teal btn-sm erp-rec-po" data-id="${p.id}">${isTr ? "Mal Kabul" : "Receive"}</button>` : ""}<button type="button" class="btn btn-danger btn-sm erp-del-po" data-id="${p.id}">${isTr ? "Sil" : "Del"}</button></div></td></tr>`).join("") || `<tr><td colspan="7">${isTr ? "Satın alma siparişi yok." : "No purchase orders yet."}</td></tr>`}
        </tbody></table></div></div>`;
    } else if (tab === "invoices") {
      if (!state.ocrData && !state._ocrLoading) {
        state._ocrLoading = true;
        apiGet("/api/erp/ocr/documents")
          .then((res) => { state.ocrData = res; state._ocrLoading = false; if (state.view === "erp" && state.erpTab === "invoices") renderErp(root); })
          .catch(() => { state._ocrLoading = false; });
      }
      const ocr = state.ocrData || { kpis: {}, documents: [], capabilities: { engines: [], detector: {} } };
      const okpi = ocr.kpis || {};
      const ocaps = ocr.capabilities || {};
      const allOcrDocs = ocr.documents || [];
      const qFilter = (state.ocrSearch || "").trim().toLowerCase();
      const sFilter = state.ocrStatusFilter || "";
      const ocrDocs = allOcrDocs.filter((doc) => {
        if (sFilter && doc.status !== sFilter && doc.doc_type !== sFilter) return false;
        if (!qFilter) return true;
        return [doc.vendor_name, doc.doc_no, doc.tax_id, doc.category, doc.original_filename].join(" ").toLowerCase().includes(qFilter);
      });
      const selDoc = state.ocrSelectedDoc || null;
      const previewVar = state.ocrPreviewVariant || "proc";
      const detInfo = ocaps.detector || {};
      const availEngines = (ocaps.engines || []).filter((e) => e.available);
      const cats = ["Genel", "Akaryakıt", "Yemek & İkram", "Kırtasiye & Ofis", "Yazılım & Bulut", "Kargo & Lojistik", "Enerji & İletişim", "Bakım & Onarım", "Kira", "Vergi", "Diğer"];
      const payMethods = ["Banka / EFT", "Kredi Kartı", "Kasa / Nakit", "Çek / Senet"];

      panel = `
        <div class="ocr-kpi-grid">
          <div class="perf-kpi-card"><div class="perf-kpi-label">${esc(tr("ocr_kpi_total", isTr ? "Taranan Belge" : "Scanned Docs"))}</div><div class="perf-kpi-val">${okpi.total_docs || 0}</div><div class="perf-kpi-sub">${okpi.fatura_count || 0} ${isTr ? "fatura" : "inv"} &middot; ${okpi.fis_count || 0} ${isTr ? "fiş" : "rcpt"}</div></div>
          <div class="perf-kpi-card"><div class="perf-kpi-label">${esc(tr("ocr_kpi_review", isTr ? "İnceleme Bekleyen" : "Pending Review"))}</div><div class="perf-kpi-val">${okpi.review_count || 0}</div><div class="perf-kpi-sub">${okpi.posted_count || 0} ${isTr ? "ERP'ye işlendi" : "posted"}</div></div>
          <div class="perf-kpi-card"><div class="perf-kpi-label">${esc(tr("ocr_kpi_amount", isTr ? "Toplam Tutar" : "Total Amount"))}</div><div class="perf-kpi-val">${fmtMoney(okpi.total_amount || 0)}</div><div class="perf-kpi-sub">${isTr ? `Ort. güven: %${Math.round((okpi.avg_confidence || 0) * 100)}` : `Avg. conf: ${Math.round((okpi.avg_confidence || 0) * 100)}%`}</div></div>
          <div class="perf-kpi-card"><div class="perf-kpi-label">${esc(tr("ocr_kpi_vat", isTr ? "Toplam KDV" : "Total VAT"))}</div><div class="perf-kpi-val">${fmtMoney(okpi.total_vat || 0)}</div><div class="perf-kpi-sub">${okpi.duplicate_count || 0} ${isTr ? "mükerrer uyarı" : "duplicate flags"}</div></div>
        </div>

        <div class="card" style="margin-bottom:14px">
          <div class="card-head" style="flex-wrap:wrap;gap:8px">
            <h3 class="card-title">${esc(tr("ocr_title", isTr ? "Akıllı Fatura & Fiş Tarayıcı" : "Smart Invoice & Receipt Scanner"))}</h3>
            <div style="display:flex;gap:6px;flex-wrap:wrap">
              <button id="ocrStartTourBtn" type="button" class="btn btn-secondary btn-sm" data-tip="${isTr ? "Bu sayfadaki fatura ve fiş tarama adımlarını örneklerle baloncuk üzerinden anlatır." : "Walk through Invoice & Receipt OCR steps with example bubbles."}">${isTr ? "? Baloncukla Anlat" : "? Bubble Tour"}</button>
              <a href="/api/erp/ocr/export.xlsx" class="btn btn-secondary btn-sm" data-tip="${isTr ? "Taranan tüm fatura ve fişleri Excel (.xlsx) tablosu olarak indirir." : "Download scanned invoices and receipts as Excel (.xlsx)."}">${esc(tr("ocr_export_xlsx", isTr ? "Faturalar XLSX" : "Invoices XLSX"))}</a>
              <a href="/api/erp/ocr/export.csv" class="btn btn-secondary btn-sm" data-tip="${isTr ? "Taranan tüm fatura ve fişleri CSV formatında indirir." : "Download scanned invoices and receipts as CSV."}">${esc(tr("ocr_export_csv", isTr ? "Faturalar CSV" : "Invoices CSV"))}</a>
            </div>
          </div>
          ${state.ocrBusy ? `<div class="ocr-progress-bar"><span>${esc(tr("ocr_scanning", isTr ? "Belge arka planda işleniyor..." : "Processing document in background..."))}</span></div>` : ""}
          <div class="ocr-studio-grid">
            <div id="ocrDropzone" class="ocr-dropzone" tabindex="0" role="button">
              <span class="ocr-drop-icon" aria-hidden="true">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><path d="M12 18v-6"/><path d="m9 15 3-3 3 3"/></svg>
              </span>
              <div class="ocr-drop-title">${esc(tr("ocr_drop_title", isTr ? "Fatura veya fiş fotoğrafını buraya bırakın ya da seçin" : "Drop invoice or receipt photo here, or browse"))}</div>
              <div class="ocr-drop-sub">${esc(tr("ocr_drop_sub", isTr ? "JPG, PNG, WEBP, TIFF veya PDF (maks. 12 MB). Eğim, gölge ve perspektif otomatik düzeltilir." : "JPG, PNG, WEBP, TIFF or PDF (max 12 MB)."))}</div>
              <div class="ocr-drop-actions">
                <button id="ocrPickBtn" type="button" class="btn btn-primary btn-sm" data-tip="${isTr ? "Bilgisayardan fatura/fiş fotoğrafı veya dijital PDF dosyası seçer." : "Pick an invoice/receipt image or PDF from disk."}">${esc(tr("ocr_pick_btn", isTr ? "Dosya Seç" : "Choose File"))}</button>
                <button id="ocrCamBtn" type="button" class="btn btn-secondary btn-sm" data-tip="${isTr ? "Bilgisayar veya telefon kamerasıyla canlı fotoğraf çekip doğrudan tarar." : "Capture a live photo via webcam/camera and scan immediately."}">${esc(tr("ocr_camera_btn", isTr ? "Kameradan Çek" : "Capture with Camera"))}</button>
              </div>
              <input id="ocrFileInput" type="file" accept="image/*,application/pdf" capture="environment" style="display:none" />
            </div>
            <div class="ocr-opts-stack">
              <label>${esc(tr("ocr_dir_lbl", isTr ? "Yön" : "Direction"))}
                <select id="ocrDirSel">
                  <option value="expense" ${(state.ocrDir || "expense") === "expense" ? "selected" : ""}>${esc(tr("ocr_dir_expense", isTr ? "Gider / Alış" : "Expense / Purchase"))}</option>
                  <option value="income" ${state.ocrDir === "income" ? "selected" : ""}>${esc(tr("ocr_dir_income", isTr ? "Gelir / Satış" : "Income / Sales"))}</option>
                </select>
              </label>
              <label>${esc(tr("ocr_mode_lbl", isTr ? "Görüntü İyileştirme" : "Image Enhancement"))}
                <select id="ocrModeSel" data-tip="${isTr ? "Termal/gölgeli fişler için 'Termal Fiş', düz taranmış belgeler için 'Temiz Tarama' seçin." : "Use Thermal Receipt for shadowed paper receipts, Clean Scan for flat scans."}">
                  <option value="auto" ${(state.ocrMode || "auto") === "auto" ? "selected" : ""}>${esc(tr("ocr_mode_auto", isTr ? "Otomatik (Dengeli)" : "Auto (Balanced)"))}</option>
                  <option value="receipt" ${state.ocrMode === "receipt" ? "selected" : ""}>${esc(tr("ocr_mode_receipt", isTr ? "Termal Fiş (Gölge Temizleme)" : "Thermal Receipt"))}</option>
                  <option value="clean" ${state.ocrMode === "clean" ? "selected" : ""}>${esc(tr("ocr_mode_clean", isTr ? "Temiz Tarama / Dijital" : "Clean Scan"))}</option>
                </select>
              </label>
              <label>${esc(tr("ocr_engine_lbl", isTr ? "OCR Motoru" : "OCR Engine"))}
                <select id="ocrEngineSel" data-tip="${isTr ? "Otomatik mod dijital PDF'lerde doğrudan metin okur, görsellerde yerel Türkçe OCR kullanır." : "Auto mode reads digital PDFs directly and uses offline local OCR for images."}">
                  <option value="auto" ${(state.ocrEngine || "auto") === "auto" ? "selected" : ""}>${esc(tr("ocr_engine_auto", isTr ? "Otomatik (Önerilen)" : "Auto (Recommended)"))}</option>
                  ${availEngines.map((e) => `<option value="${esc(e.id)}" ${state.ocrEngine === e.id ? "selected" : ""}>${esc(e.name)}</option>`).join("")}
                </select>
              </label>
              <div class="ocr-engine-pill">
                <span>${isTr ? "Bölge Algılama" : "Layout Detector"}</span>
                <span class="badge badge-info">${detInfo.yolo_onnx_present ? "YOLOv8 ONNX" : (isTr ? "OpenCV Düzen" : "OpenCV Layout")}</span>
              </div>
            </div>
          </div>
        </div>

        ${selDoc ? `
        <div class="card" style="margin-bottom:14px">
          <div class="card-head" style="flex-wrap:wrap;gap:8px">
            <h3 class="card-title">${esc(tr("ocr_review_title", isTr ? "Tarama Kontrolü & Düzenleme" : "Scan Verification & Edit"))} #${selDoc.id}</h3>
            <div style="display:flex;gap:6px;align-items:center">
              <span class="badge ${selDoc.status === "posted" ? "badge-ok" : "badge-info"}">${selDoc.status === "posted" ? esc(tr("ocr_posted_badge", isTr ? "ERP'ye İşlendi" : "Posted")) : (isTr ? "İncelemede" : "Review")}</span>
              <button type="button" id="ocrCloseReview" class="fx-modal-close" aria-label="Close">&times;</button>
            </div>
          </div>
          ${selDoc.duplicate_of_id ? `<div class="ocr-dup-banner">${esc(tr("ocr_dup_warn", isTr ? "Olası mükerrer belge tespit edildi." : "Possible duplicate detected."))} (#${selDoc.duplicate_of_id})</div>` : ""}
          <div class="ocr-review-grid">
            <div class="ocr-preview-shell">
              <div class="ocr-preview-head">
                <span style="font-size:12px;font-weight:600">${esc(selDoc.original_filename || "-")}</span>
                <div style="display:flex;gap:4px">
                  <button type="button" class="btn btn-secondary btn-sm ocr-var-btn" data-var="proc" ${selDoc.has_proc_image ? "" : "disabled"}>${isTr ? "İşlenmiş" : "Enhanced"}</button>
                  <button type="button" class="btn btn-secondary btn-sm ocr-var-btn" data-var="orig">${isTr ? "Orijinal" : "Original"}</button>
                </div>
              </div>
              <div class="ocr-preview-img-wrap">
                ${selDoc.mime_type === "application/pdf" && previewVar !== "proc"
                  ? `<div class="empty-box">${isTr ? "PDF belgesi — metin doğrudan ayrıştırıldı." : "PDF document — text extracted directly."}</div>`
                  : `<img src="/api/erp/ocr/image?id=${selDoc.id}&variant=${previewVar}" alt="Scan preview" />`}
              </div>
              <div class="ocr-meta-chips">
                <span>${esc(selDoc.engine_used || "-")}</span>
                <span>&middot; ${selDoc.duration_ms || 0} ms</span>
                ${selDoc.preprocess && selDoc.preprocess.perspective_warped ? `<span>&middot; ${isTr ? "Perspektif düzeltildi" : "Perspective warped"}</span>` : ""}
                ${selDoc.preprocess && selDoc.preprocess.skew_angle ? `<span>&middot; ${isTr ? "Eğim" : "Skew"}: ${selDoc.preprocess.skew_angle}&deg;</span>` : ""}
                ${selDoc.preprocess && selDoc.preprocess.sharpness_score ? `<span>&middot; ${isTr ? "Keskinlik" : "Sharp"}: ${selDoc.preprocess.sharpness_score}</span>` : ""}
              </div>
            </div>
            <div>
              <div class="ocr-flags-row">
                <span class="badge ${selDoc.math_consistent ? "badge-ok" : "badge-danger"}">${selDoc.math_consistent ? esc(tr("ocr_math_ok", isTr ? "Tutar doğrulandı" : "Math OK")) : esc(tr("ocr_math_warn", isTr ? "Tutar kontrol edin" : "Check math"))}</span>
                ${selDoc.tax_id ? `<span class="badge ${selDoc.tax_id_valid ? "badge-ok" : "badge-danger"}">${selDoc.tax_id_valid ? esc(tr("ocr_vkn_ok", isTr ? "VKN/TCKN geçerli" : "Valid ID")) : esc(tr("ocr_vkn_warn", isTr ? "VKN kontrol edin" : "Check ID"))}</span>` : ""}
                <span class="badge badge-info">${isTr ? `Güven: %${Math.round((selDoc.overall_confidence || 0) * 100)}` : `Conf: ${Math.round((selDoc.overall_confidence || 0) * 100)}%`}</span>
              </div>
              <div class="ocr-form-grid">
                <label>${isTr ? "Belge Türü" : "Type"}<select id="odType"><option value="fis" ${selDoc.doc_type === "fis" ? "selected" : ""}>${isTr ? "Fiş" : "Receipt"}</option><option value="fatura" ${selDoc.doc_type === "fatura" ? "selected" : ""}>${isTr ? "Fatura" : "Invoice"}</option></select></label>
                <label>${isTr ? "Yön" : "Direction"}<select id="odDir"><option value="expense" ${selDoc.direction === "expense" ? "selected" : ""}>${isTr ? "Gider" : "Expense"}</option><option value="income" ${selDoc.direction === "income" ? "selected" : ""}>${isTr ? "Gelir" : "Income"}</option></select></label>
                <label>${isTr ? "Belge Tarihi" : "Date"}<input id="odDate" type="date" value="${esc(selDoc.issue_date || "")}" /></label>
                <label class="ocr-span-2">${isTr ? "Satıcı / İşletme Adı" : "Vendor / Business"}<input id="odVendor" type="text" value="${esc(selDoc.vendor_name || "")}" /></label>
                <label>${isTr ? "VKN / TCKN" : "Tax ID"}<input id="odTax" type="text" value="${esc(selDoc.tax_id || "")}" /></label>
                <label>${isTr ? "Belge / Fiş No" : "Doc / Receipt No"}<input id="odDocNo" type="text" value="${esc(selDoc.doc_no || "")}" /></label>
                <label>${isTr ? "Kategori" : "Category"}<select id="odCat">${cats.map((c) => `<option value="${esc(c)}" ${selDoc.category === c ? "selected" : ""}>${esc(c)}</option>`).join("")}</select></label>
                <label>${isTr ? "Ödeme Kanalı" : "Payment"}<select id="odPay">${payMethods.map((m) => `<option value="${esc(m)}" ${selDoc.payment_method === m ? "selected" : ""}>${esc(m)}</option>`).join("")}</select></label>
                <label>${isTr ? "Matrah (KDV Hariç)" : "Subtotal"}<input id="odSub" type="number" step="0.01" value="${Number(selDoc.subtotal || 0).toFixed(2)}" /></label>
                <label>${isTr ? "KDV %" : "VAT %"}<input id="odVatRate" type="number" step="1" value="${Number(selDoc.vat_rate || 20)}" /></label>
                <label>${isTr ? "KDV Tutarı" : "VAT Amount"}<input id="odVatAmt" type="number" step="0.01" value="${Number(selDoc.vat_total || 0).toFixed(2)}" /></label>
                <label>${isTr ? "Genel Toplam" : "Grand Total"}<input id="odGrand" type="number" step="0.01" value="${Number(selDoc.grand_total || 0).toFixed(2)}" /></label>
                <label>${isTr ? "Para Birimi" : "Currency"}<select id="odCur"><option value="TRY" ${selDoc.currency === "TRY" ? "selected" : ""}>TRY</option><option value="USD" ${selDoc.currency === "USD" ? "selected" : ""}>USD</option><option value="EUR" ${selDoc.currency === "EUR" ? "selected" : ""}>EUR</option><option value="GBP" ${selDoc.currency === "GBP" ? "selected" : ""}>GBP</option></select></label>
                <label>${isTr ? "Not" : "Notes"}<input id="odNotes" type="text" value="${esc(selDoc.notes || "")}" /></label>
              </div>
              ${(selDoc.line_items || []).length ? `<div class="table-wrap" style="margin-top:10px"><table class="op-table"><thead><tr><th>${isTr ? "Kalem" : "Item"}</th><th>${isTr ? "Miktar" : "Qty"}</th><th>${isTr ? "Birim" : "Unit"}</th><th>${isTr ? "Toplam" : "Total"}</th></tr></thead><tbody>${selDoc.line_items.map((li) => `<tr><td>${esc(li.description)}</td><td>${li.qty}</td><td>${fmtMoney(li.unit_price, selDoc.currency)}</td><td><strong>${fmtMoney(li.line_total, selDoc.currency)}</strong></td></tr>`).join("")}</tbody></table></div>` : ""}
              <details class="ocr-raw-box"><summary>${esc(tr("ocr_raw_toggle", isTr ? "Okunan ham metni göster" : "Show extracted raw text"))}</summary><pre>${esc(selDoc.raw_text || "-")}</pre></details>
              <div class="ocr-actions-bar">
                <button type="button" id="odDelBtn" class="btn btn-danger btn-sm" data-id="${selDoc.id}" data-tip="${isTr ? "Bu tarama kaydını ve saklanan görüntüsünü siler." : "Delete this scanned record and its stored image."}">${isTr ? "Sil" : "Delete"}</button>
                <button type="button" id="odSaveBtn" class="btn btn-secondary btn-sm" data-id="${selDoc.id}" data-tip="${isTr ? "Düzenlediğiniz tutar, tarih, VKN ve kategori bilgilerini kaydeder." : "Save edited amount, date, tax ID, and category fields."}">${esc(tr("ocr_save_btn", isTr ? "Değişiklikleri Kaydet" : "Save Changes"))}</button>
                ${selDoc.status !== "posted" ? `<button type="button" id="odPostFinBtn" class="btn btn-primary btn-sm" data-id="${selDoc.id}" data-tip="${isTr ? "Onaylanan fiş/faturayı KDV bilgisiyle tek tıkla Finans & Kasa hareketine işler." : "Post this verified scan straight into Finance & Cashbook with VAT details."}">${esc(tr("ocr_post_fin_btn", isTr ? "Kasaya İşle" : "Post to Cashbook"))}</button><button type="button" id="odPostInvBtn" class="btn btn-teal btn-sm" data-id="${selDoc.id}" data-tip="${isTr ? "Onaylanan belgeyi ERP Faturalar tablosuna resmi takip kaydı olarak aktarır." : "Create an ERP Invoice tracking record from this scan."}">${esc(tr("ocr_post_inv_btn", isTr ? "ERP Faturası Oluştur" : "Create ERP Invoice"))}</button>` : `<span class="badge badge-ok">${esc(selDoc.posted_ref || "OK")}</span>`}
              </div>
            </div>
          </div>
        </div>` : ""}

        <div class="card" style="margin-bottom:14px">
          <div class="card-head" style="flex-wrap:wrap;gap:8px">
            <h3 class="card-title">${isTr ? "Taranan Fatura & Fiş Kayıtları" : "Scanned Invoices & Receipts"} (${ocrDocs.length})</h3>
          </div>
          <div class="ocr-filter-bar">
            <input id="ocrSearchInp" type="text" placeholder="${isTr ? "Satıcı, belge no, VKN veya kategori ara..." : "Search vendor, doc no, tax ID..."}" value="${esc(state.ocrSearch || "")}" />
            <select id="ocrStatusSel" style="height:32px">
              <option value="" ${!sFilter ? "selected" : ""}>${isTr ? "Tümü" : "All"}</option>
              <option value="review" ${sFilter === "review" ? "selected" : ""}>${isTr ? "İnceleme Bekleyen" : "Pending Review"}</option>
              <option value="posted" ${sFilter === "posted" ? "selected" : ""}>${isTr ? "ERP'ye İşlenen" : "Posted"}</option>
              <option value="fatura" ${sFilter === "fatura" ? "selected" : ""}>${isTr ? "Sadece Fatura" : "Invoices Only"}</option>
              <option value="fis" ${sFilter === "fis" ? "selected" : ""}>${isTr ? "Sadece Fiş" : "Receipts Only"}</option>
            </select>
          </div>
          <div class="table-wrap"><table class="op-table"><thead><tr><th>${isTr ? "Belge" : "Doc"}</th><th>${isTr ? "Satıcı / VKN" : "Vendor / Tax ID"}</th><th>${isTr ? "Tarih" : "Date"}</th><th>KDV</th><th>${isTr ? "Toplam" : "Total"}</th><th>${isTr ? "Güven" : "Conf."}</th><th>${isTr ? "Durum" : "Status"}</th><th>${isTr ? "İşlem" : "Action"}</th></tr></thead><tbody>
            ${ocrDocs.map((doc) => `<tr class="${selDoc && selDoc.id === doc.id ? "ocr-row-active" : ""}"><td><strong>${esc(doc.doc_no || `#${doc.id}`)}</strong><br/><span class="approval-meta">${doc.doc_type === "fatura" ? (isTr ? "Fatura" : "Invoice") : (isTr ? "Fiş" : "Receipt")} &middot; ${esc(doc.category)}</span></td><td><strong>${esc(doc.vendor_name || "-")}</strong><br/><span class="approval-meta">${esc(doc.tax_id || "-")}</span></td><td>${esc(doc.issue_date || "-")}</td><td>${fmtMoney(doc.vat_total, doc.currency)}</td><td><strong>${fmtMoney(doc.grand_total, doc.currency)}</strong></td><td><span class="ocr-conf-bar"><span class="ocr-conf-track"><span class="ocr-conf-fill" style="width:${Math.round((doc.overall_confidence || 0) * 100)}%"></span></span>${isTr ? `%${Math.round((doc.overall_confidence || 0) * 100)}` : `${Math.round((doc.overall_confidence || 0) * 100)}%`}</span></td><td><span class="badge ${doc.status === "posted" ? "badge-ok" : "badge-info"}">${doc.status === "posted" ? (isTr ? "İşlendi" : "Posted") : (isTr ? "İnceleme" : "Review")}</span>${doc.duplicate_of_id ? ` <span class="badge badge-danger">${isTr ? "Mükerrer?" : "Dup?"}</span>` : ""}</td><td><div style="display:flex;gap:4px"><button type="button" class="btn btn-secondary btn-sm ocr-open-doc" data-id="${doc.id}">${isTr ? "İncele" : "Review"}</button><button type="button" class="btn btn-danger btn-sm ocr-del-doc" data-id="${doc.id}">${isTr ? "Sil" : "Del"}</button></div></td></tr>`).join("") || `<tr><td colspan="8">${isTr ? "Henüz taranan fatura veya fiş yok. Yukarıdan fotoğraf yükleyin veya kameradan çekin." : "No scanned documents yet. Upload a photo or use the camera above."}</td></tr>`}
          </tbody></table></div>
        </div>

        <div class="card ocr-section-sep" style="margin-bottom:14px">
          <div class="card-head" style="flex-wrap:wrap;gap:8px">
            <h3 class="card-title">${isTr ? "Manuel Fatura Takip & Teklif Dönüştürme" : "Manual Invoice Tracking & Quote Conversion"}</h3>
            <span class="approval-meta">${isTr ? "Yerel ERP takip kaydıdır; resmi GİB e-Fatura yerine geçmez." : "Local ERP ledger record, not statutory e-invoice submission."}</span>
          </div>
          ${quotes.length ? `<div class="toolbar-row" style="margin-bottom:10px;padding-bottom:10px;border-bottom:1px solid var(--fx-border)"><select id="erpQSel" style="min-width:260px">${quotes.map((q) => `<option value="${q.id}">${esc(q.quote_no)} — ${esc(q.customer_name)} (${fmtMoney(q.grand_total, q.currency)})</option>`).join("")}</select><button id="erpFromQBtn" class="btn btn-teal btn-sm" type="button">${isTr ? "Tekliften Fatura Oluştur" : "Convert Quote to Invoice"}</button></div>` : ""}
          <div class="team-assign-grid">
            <label>${isTr ? "Müşteri *" : "Customer *"}<input id="erpICust" type="text" /></label>
            <label>${isTr ? "Ara Toplam (KDV Hariç)" : "Subtotal"}<input id="erpISub" type="number" step="0.01" value="0" /></label>
            <label>${isTr ? "KDV %" : "VAT %"}<input id="erpIVat" type="number" value="20" /></label>
            <div style="display:flex;align-items:flex-end"><button id="erpIAddBtn" class="btn btn-primary" style="width:100%" type="button">${isTr ? "+ Fatura Kaydet" : "+ Save Invoice"}</button></div>
          </div>
        </div>
        <div class="card"><div class="table-wrap"><table class="op-table"><thead><tr><th>${isTr ? "Fatura No" : "Invoice No"}</th><th>${isTr ? "Müşteri" : "Customer"}</th><th>${isTr ? "Tarih" : "Date"}</th><th>${isTr ? "Toplam" : "Total"}</th><th>${isTr ? "Durum" : "Status"}</th><th>${isTr ? "İşlem" : "Action"}</th></tr></thead><tbody>
          ${(d.invoices || []).map((inv) => `<tr><td>${esc(inv.invoice_no)}${inv.quote_no ? `<br/><span class="approval-meta">${esc(inv.quote_no)}</span>` : ""}</td><td>${esc(inv.customer_name)}</td><td>${esc(inv.issue_date)}</td><td><strong>${fmtMoney(inv.grand_total, inv.currency)}</strong></td><td><span class="badge ${inv.status === "Ödendi" ? "badge-ok" : "badge-info"}">${esc(inv.status)}</span></td><td><div style="display:flex;gap:4px">${inv.status !== "Ödendi" ? `<button type="button" class="btn btn-teal btn-sm erp-pay-inv" data-id="${inv.id}">${isTr ? "Ödendi" : "Mark Paid"}</button>` : ""}<button type="button" class="btn btn-danger btn-sm erp-del-inv" data-id="${inv.id}">${isTr ? "Sil" : "Del"}</button></div></td></tr>`).join("") || `<tr><td colspan="6">${isTr ? "Henüz fatura kaydı yok." : "No invoices yet."}</td></tr>`}
        </tbody></table></div></div>`;
    } else if (tab === "finance") {
      panel = `
        <div class="card" style="margin-bottom:14px">
          <div class="card-head" style="flex-wrap:wrap;gap:8px">
            <h3 class="card-title">${isTr ? "Finans, Kasa & Banka Hareketi Ekle" : "Record Cashbook Entry"}</h3>
            <div style="display:flex;gap:6px;flex-wrap:wrap">
              <button id="erpGoOcrBtn" type="button" class="btn btn-primary btn-sm">${isTr ? "Fatura / Fiş Tara (OCR)" : "Scan Invoice / Receipt"}</button>
              <a href="/api/erp/export/finance.xlsx" class="btn btn-secondary btn-sm">${isTr ? "Kasa XLSX İndir" : "Export XLSX"}</a>
              <a href="/api/erp/export/finance.csv" class="btn btn-secondary btn-sm">${isTr ? "Kasa CSV İndir" : "Export CSV"}</a>
            </div>
          </div>
          <div class="team-assign-grid">
            <label>${isTr ? "Tür" : "Type"}<select id="erpFType"><option value="income">${isTr ? "Gelir / Tahsilat" : "Income"}</option><option value="expense">${isTr ? "Gider / Ödeme" : "Expense"}</option></select></label>
            <label>${isTr ? "Kategori" : "Category"}<select id="erpFCat"><option value="Satış Tahsilatı">${isTr ? "Satış Tahsilatı" : "Sales"}</option><option value="Tedarikçi Ödemesi">${isTr ? "Tedarikçi Ödemesi" : "Vendor Payment"}</option><option value="Kira">${isTr ? "Kira" : "Rent"}</option><option value="Maaş">${isTr ? "Maaş" : "Payroll"}</option><option value="Lojistik">${isTr ? "Lojistik" : "Logistics"}</option><option value="Vergi">${isTr ? "Vergi" : "Tax"}</option><option value="Diğer">${isTr ? "Diğer" : "Other"}</option></select></label>
            <label>${isTr ? "Tutar *" : "Amount *"}<input id="erpFAmt" type="number" step="0.01" value="0" /></label>
            <label>${isTr ? "Açıklama" : "Description"}<input id="erpFDesc" type="text" /></label>
            <label>${isTr ? "Cari / Kişi" : "Party"}<input id="erpFParty" type="text" /></label>
            <label>${isTr ? "Ödeme Kanalı" : "Method"}<select id="erpFMethod"><option value="Banka / EFT">${isTr ? "Banka / EFT" : "Bank Transfer"}</option><option value="Kasa / Nakit">${isTr ? "Kasa / Nakit" : "Cash"}</option><option value="Kredi Kartı">${isTr ? "Kredi Kartı" : "Card"}</option><option value="Çek / Senet">${isTr ? "Çek / Senet" : "Check / Note"}</option></select></label>
            <label>${isTr ? "Tarih" : "Date"}<input id="erpFDate" type="date" value="${new Date().toISOString().slice(0, 10)}" /></label>
            <div style="display:flex;align-items:flex-end"><button id="erpFAddBtn" class="btn btn-primary" style="width:100%" type="button">${isTr ? "+ Hareket Ekle" : "+ Record Entry"}</button></div>
          </div>
        </div>
        <div class="card"><div class="table-wrap"><table class="op-table"><thead><tr><th>${isTr ? "Tarih" : "Date"}</th><th>${isTr ? "Kategori" : "Category"}</th><th>${isTr ? "Cari / Açıklama" : "Party / Note"}</th><th>${isTr ? "Kanal" : "Method"}</th><th>${isTr ? "Tutar" : "Amount"}</th><th>${isTr ? "İşlem" : "Action"}</th></tr></thead><tbody>
          ${(d.finance_entries || []).map((f) => `<tr><td>${esc(f.entry_date)}</td><td>${esc(f.category)}</td><td><strong>${esc(f.party_name || "-")}</strong><br/><span class="approval-meta">${esc(f.description || "")}</span></td><td>${esc(f.account_method)}</td><td><span class="badge ${f.entry_type === "income" ? "badge-ok" : "badge-danger"}">${f.entry_type === "income" ? "+" : "-"}${fmtMoney(f.amount, f.currency)}</span></td><td><button type="button" class="btn btn-danger btn-sm erp-del-fin" data-id="${f.id}">${isTr ? "Sil" : "Del"}</button></td></tr>`).join("") || `<tr><td colspan="6">${isTr ? "Kasa hareketi yok." : "No entries yet."}</td></tr>`}
        </tbody></table></div></div>`;
    } else if (tab === "hr_prod") {
      panel = `
        <div class="grid-equal-2">
          <div class="card">
            <div class="card-head"><h3 class="card-title">${isTr ? "İK & Personel (Temel)" : "HR & Employees (Basic)"}</h3></div>
            <div class="form-grid">
              <label>${isTr ? "Ad Soyad *" : "Full Name *"}<input id="erpEName" type="text" /></label>
              <label>${isTr ? "Departman" : "Department"}<input id="erpEDept" type="text" value="Satış" /></label>
              <label>${isTr ? "Pozisyon" : "Role"}<input id="erpERole" type="text" /></label>
              <label>${isTr ? "Aylık Maaş" : "Monthly Salary"}<input id="erpESal" type="number" step="0.01" value="0" /></label>
            </div>
            <button id="erpEAddBtn" class="btn btn-primary btn-sm" style="margin-bottom:10px" type="button">${isTr ? "+ Personel Ekle" : "+ Add Employee"}</button>
            <div class="table-wrap"><table class="op-table"><thead><tr><th>${isTr ? "Personel" : "Employee"}</th><th>${isTr ? "Maaş" : "Salary"}</th><th>${isTr ? "İzin" : "Leave"}</th><th>${isTr ? "İşlem" : "Action"}</th></tr></thead><tbody>
              ${(d.employees || []).map((e) => `<tr><td><strong>${esc(e.full_name)}</strong><br/><span class="approval-meta">${esc(e.emp_code)} &middot; ${esc(e.department)}</span></td><td>${fmtMoney(e.salary, e.currency)}</td><td>${e.used_leave_days}/${e.annual_leave_days}</td><td><div style="display:flex;gap:3px;flex-wrap:wrap"><button type="button" class="btn btn-secondary btn-sm erp-leave-emp" data-id="${e.id}">+1 İzin</button><button type="button" class="btn btn-teal btn-sm erp-pay-emp" data-id="${e.id}">${isTr ? "Maaş İşle" : "Pay"}</button><button type="button" class="btn btn-danger btn-sm erp-del-emp" data-id="${e.id}">${isTr ? "Sil" : "Del"}</button></div></td></tr>`).join("") || `<tr><td colspan="4">${isTr ? "Personel kaydı yok." : "No employees yet."}</td></tr>`}
            </tbody></table></div>
          </div>
          <div class="card">
            <div class="card-head"><h3 class="card-title">${isTr ? "Üretim & İş Emirleri" : "Production & Work Orders"}</h3><span class="approval-meta">${isTr ? "Tamamlandığında mamul stok artar" : "Completion adds finished SKU stock"}</span></div>
            <div class="form-grid">
              <label>${isTr ? "Mamul Adı *" : "Product *"}<input id="erpWName" type="text" /></label>
              <label>${isTr ? "Stok SKU" : "SKU"}<select id="erpWSku"><option value="">--</option>${invItems.map((it) => `<option value="${esc(it.sku)}">${esc(it.sku)} — ${esc(it.name)}</option>`).join("")}</select></label>
              <label>${isTr ? "Hedef Adet" : "Target Qty"}<input id="erpWQty" type="number" min="1" value="5" /></label>
              <label>${isTr ? "Termin" : "Due Date"}<input id="erpWDate" type="date" /></label>
            </div>
            <button id="erpWAddBtn" class="btn btn-primary btn-sm" style="margin-bottom:10px" type="button">${isTr ? "+ İş Emri Aç" : "+ Create Work Order"}</button>
            <div class="table-wrap"><table class="op-table"><thead><tr><th>WO</th><th>${isTr ? "Mamul" : "Product"}</th><th>${isTr ? "Adet" : "Qty"}</th><th>${isTr ? "Durum" : "Status"}</th><th>${isTr ? "İşlem" : "Action"}</th></tr></thead><tbody>
              ${(d.work_orders || []).map((w) => `<tr><td>${esc(w.wo_no)}</td><td><strong>${esc(w.product_name)}</strong>${w.sku ? ` <span class="approval-meta">(${esc(w.sku)})</span>` : ""}</td><td>${w.target_qty}</td><td><span class="badge ${w.status === "Tamamlandi" ? "badge-ok" : "badge-info"}">${w.status === "Tamamlandi" ? (isTr ? "Tamamlandı" : "Done") : (isTr ? "Planlandı" : "Planned")}</span></td><td><div style="display:flex;gap:3px">${w.status !== "Tamamlandi" ? `<button type="button" class="btn btn-teal btn-sm erp-done-wo" data-id="${w.id}">${isTr ? "Tamamla" : "Done"}</button>` : ""}<button type="button" class="btn btn-danger btn-sm erp-del-wo" data-id="${w.id}">${isTr ? "Sil" : "Del"}</button></div></td></tr>`).join("") || `<tr><td colspan="5">${isTr ? "İş emri yok." : "No work orders yet."}</td></tr>`}
            </tbody></table></div>
          </div>
        </div>`;
    }

    root.innerHTML = `
      <div class="st-tabs" role="tablist">
        ${tabs.map((t) => `<button type="button" class="st-tab ${tab === t.id ? "active" : ""}" data-erp-tab="${t.id}">${esc(t.label)}</button>`).join("")}
      </div>
      <div class="st-panel">${panel}</div>
    `;

    root.querySelectorAll("[data-erp-tab]").forEach((btn) => {
      btn.onclick = () => { state.erpTab = btn.dataset.erpTab; renderErp(root); };
    });

    const erpPost = async (url, body, okMsg) => {
      try {
        const res = await apiPost(url, body);
        if (res.erp) state.erpData = res.erp;
        if (res.inventory && state.bootstrap) state.bootstrap.inventory = res.inventory;
        showToast(okMsg || res.message || "OK", "success");
        renderErp(root);
      } catch (e) { showToast(e.message, true); }
    };

    if ($("erpGoFinBtn")) $("erpGoFinBtn").onclick = () => { state.erpTab = "finance"; renderErp(root); };
    if ($("erpGoOcrBtn")) $("erpGoOcrBtn").onclick = () => { state.erpTab = "invoices"; renderErp(root); };
    if ($("ocrStartTourBtn")) $("ocrStartTourBtn").onclick = () => startTour(0, "erp");

    // ── Invoice / Receipt OCR Studio Event Handlers ──
    const pollOcrJob = async (jobId) => {
      for (let i = 0; i < 60; i++) {
        await new Promise((r) => setTimeout(r, 320));
        try {
          const jr = await apiGet(`/api/erp/ocr/jobs?job_id=${encodeURIComponent(jobId)}`);
          const job = jr.job || {};
          if (job.status === "completed") {
            state.ocrBusy = false;
            if (job.document) state.ocrSelectedDoc = job.document;
            state.ocrData = await apiGet("/api/erp/ocr/documents");
            showToast(isTr ? "Belge başarıyla tarandı ve ayrıştırıldı." : "Document scanned successfully.", "success");
            if (state.view === "erp" && state.erpTab === "invoices") renderErp(root);
            return;
          }
          if (job.status === "failed") {
            state.ocrBusy = false;
            showToast(job.error_message || (isTr ? "Tarama başarısız." : "Scan failed."), true);
            if (state.view === "erp" && state.erpTab === "invoices") renderErp(root);
            return;
          }
        } catch (err) {
          state.ocrBusy = false;
          showToast(err.message, true);
          return;
        }
      }
      state.ocrBusy = false;
      if (state.view === "erp" && state.erpTab === "invoices") renderErp(root);
    };

    const submitOcrFile = async (dataUrl, filename) => {
      state.ocrBusy = true;
      renderErp(root);
      try {
        const res = await apiPost("/api/erp/ocr/scan", {
          file_base64: dataUrl,
          filename: filename || "belge.jpg",
          direction: state.ocrDir || "expense",
          preprocess_mode: state.ocrMode || "auto",
          engine: state.ocrEngine || "auto",
          lang: currentLang(),
          sync: false,
        });
        if (res.ocr) state.ocrData = res.ocr;
        if (res.job_id) {
          pollOcrJob(res.job_id);
        } else {
          state.ocrBusy = false;
          renderErp(root);
        }
      } catch (e) {
        state.ocrBusy = false;
        showToast(e.message, true);
        renderErp(root);
      }
    };

    const handlePickedFile = (file) => {
      if (!file) return;
      if (file.size > 12 * 1024 * 1024) {
        showToast(isTr ? "Dosya 12 MB sınırını aşıyor." : "File exceeds 12 MB limit.", true);
        return;
      }
      const reader = new FileReader();
      reader.onload = () => submitOcrFile(String(reader.result || ""), file.name || "belge.jpg");
      reader.readAsDataURL(file);
    };

    const openOcrCameraModal = async () => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        showToast(tr("ocr_cam_err", isTr ? "Kamera erişimi desteklenmiyor." : "Camera unavailable."), true);
        return;
      }
      let stream = null;
      const modal = document.createElement("div");
      modal.className = "ocr-cam-modal";
      modal.innerHTML = `<div class="ocr-cam-card">
        <div class="card-head"><h3 class="card-title">${esc(tr("ocr_cam_title", isTr ? "Kameradan Fatura / Fiş Tara" : "Scan with Camera"))}</h3><button type="button" class="fx-modal-close" id="ocrCamClose">&times;</button></div>
        <video id="ocrCamVideo" class="ocr-cam-view" autoplay playsinline></video>
        <div style="display:flex;justify-content:flex-end;gap:8px">
          <button type="button" class="btn btn-secondary btn-sm" id="ocrCamCancel">${isTr ? "Vazgeç" : "Cancel"}</button>
          <button type="button" class="btn btn-primary btn-sm" id="ocrCamSnap">${esc(tr("ocr_cam_snap", isTr ? "Fotoğraf Çek" : "Capture Photo"))}</button>
        </div>
      </div>`;
      document.body.appendChild(modal);
      const cleanup = () => {
        if (stream) stream.getTracks().forEach((t) => t.stop());
        modal.remove();
      };
      modal.querySelector("#ocrCamClose").onclick = cleanup;
      modal.querySelector("#ocrCamCancel").onclick = cleanup;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
        const vid = modal.querySelector("#ocrCamVideo");
        vid.srcObject = stream;
        modal.querySelector("#ocrCamSnap").onclick = () => {
          const canvas = document.createElement("canvas");
          canvas.width = vid.videoWidth || 1280;
          canvas.height = vid.videoHeight || 720;
          canvas.getContext("2d").drawImage(vid, 0, 0, canvas.width, canvas.height);
          const dataUrl = canvas.toDataURL("image/jpeg", 0.92);
          cleanup();
          submitOcrFile(dataUrl, `kamera_${Date.now()}.jpg`);
        };
      } catch (_err) {
        cleanup();
        showToast(tr("ocr_cam_err", isTr ? "Kamera izni alınamadı." : "Camera unavailable."), true);
      }
    };

    if ($("ocrDirSel")) $("ocrDirSel").onchange = () => { state.ocrDir = $("ocrDirSel").value; };
    if ($("ocrModeSel")) $("ocrModeSel").onchange = () => { state.ocrMode = $("ocrModeSel").value; };
    if ($("ocrEngineSel")) $("ocrEngineSel").onchange = () => { state.ocrEngine = $("ocrEngineSel").value; };
    if ($("ocrPickBtn")) $("ocrPickBtn").onclick = (ev) => { ev.stopPropagation(); $("ocrFileInput").click(); };
    if ($("ocrCamBtn")) $("ocrCamBtn").onclick = (ev) => { ev.stopPropagation(); openOcrCameraModal(); };
    if ($("ocrFileInput")) $("ocrFileInput").onchange = (ev) => { handlePickedFile(ev.target.files && ev.target.files[0]); };
    if ($("ocrDropzone")) {
      const dz = $("ocrDropzone");
      dz.onclick = (ev) => { if (ev.target === dz || ev.target.classList.contains("ocr-drop-title") || ev.target.classList.contains("ocr-drop-sub")) $("ocrFileInput").click(); };
      dz.ondragover = (ev) => { ev.preventDefault(); dz.classList.add("is-drag"); };
      dz.ondragleave = () => dz.classList.remove("is-drag");
      dz.ondrop = (ev) => { ev.preventDefault(); dz.classList.remove("is-drag"); const f = ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files[0]; handlePickedFile(f); };
    }
    if ($("ocrSearchInp")) $("ocrSearchInp").oninput = (ev) => { state.ocrSearch = ev.target.value; clearTimeout(window._ocrSrchT); window._ocrSrchT = setTimeout(() => { if (state.view === "erp" && state.erpTab === "invoices") renderErp(root); }, 180); };
    if ($("ocrStatusSel")) $("ocrStatusSel").onchange = (ev) => { state.ocrStatusFilter = ev.target.value; renderErp(root); };
    if ($("ocrCloseReview")) $("ocrCloseReview").onclick = () => { state.ocrSelectedDoc = null; renderErp(root); };
    root.querySelectorAll(".ocr-var-btn").forEach((b) => { b.onclick = () => { state.ocrPreviewVariant = b.dataset.var; renderErp(root); }; });
    root.querySelectorAll(".ocr-open-doc").forEach((b) => {
      b.onclick = async () => {
        try {
          const res = await apiGet(`/api/erp/ocr/documents?id=${Number(b.dataset.id)}`);
          state.ocrSelectedDoc = res.document;
          state.ocrPreviewVariant = res.document && res.document.has_proc_image ? "proc" : "orig";
          renderErp(root);
        } catch (e) { showToast(e.message, true); }
      };
    });
    root.querySelectorAll(".ocr-del-doc").forEach((b) => {
      b.onclick = async () => {
        try {
          const id = Number(b.dataset.id);
          const res = await apiPost("/api/erp/ocr/documents/delete", { id });
          if (res.ocr) state.ocrData = res.ocr;
          if (state.ocrSelectedDoc && state.ocrSelectedDoc.id === id) state.ocrSelectedDoc = null;
          showToast(isTr ? "Taranan belge silindi." : "Scanned document deleted.", "success");
          renderErp(root);
        } catch (e) { showToast(e.message, true); }
      };
    });

    const collectOcrForm = (id) => ({
      id,
      doc_type: $("odType").value,
      direction: $("odDir").value,
      issue_date: $("odDate").value,
      vendor_name: $("odVendor").value,
      tax_id: $("odTax").value,
      doc_no: $("odDocNo").value,
      category: $("odCat").value,
      payment_method: $("odPay").value,
      subtotal: Number($("odSub").value || 0),
      vat_rate: Number($("odVatRate").value || 20),
      vat_total: Number($("odVatAmt").value || 0),
      grand_total: Number($("odGrand").value || 0),
      currency: $("odCur").value,
      notes: $("odNotes").value,
    });
    if ($("odSaveBtn")) $("odSaveBtn").onclick = async () => {
      try {
        const res = await apiPost("/api/erp/ocr/documents/update", collectOcrForm(Number($("odSaveBtn").dataset.id)));
        if (res.document) state.ocrSelectedDoc = res.document;
        if (res.ocr) state.ocrData = res.ocr;
        showToast(isTr ? "Değişiklikler kaydedildi." : "Changes saved.", "success");
        renderErp(root);
      } catch (e) { showToast(e.message, true); }
    };
    const postOcrDoc = async (id, target) => {
      try {
        await apiPost("/api/erp/ocr/documents/update", collectOcrForm(id));
        const res = await apiPost("/api/erp/ocr/documents/post", { id, target });
        if (res.document) state.ocrSelectedDoc = res.document;
        if (res.ocr) state.ocrData = res.ocr;
        if (res.erp) state.erpData = res.erp;
        showToast(res.message || (isTr ? "ERP'ye işlendi." : "Posted to ERP."), "success");
        renderErp(root);
      } catch (e) { showToast(e.message, true); }
    };
    if ($("odPostFinBtn")) $("odPostFinBtn").onclick = () => postOcrDoc(Number($("odPostFinBtn").dataset.id), "finance");
    if ($("odPostInvBtn")) $("odPostInvBtn").onclick = () => postOcrDoc(Number($("odPostInvBtn").dataset.id), "invoice");
    if ($("odDelBtn")) $("odDelBtn").onclick = async () => {
      try {
        const id = Number($("odDelBtn").dataset.id);
        const res = await apiPost("/api/erp/ocr/documents/delete", { id });
        if (res.ocr) state.ocrData = res.ocr;
        state.ocrSelectedDoc = null;
        showToast(isTr ? "Taranan belge silindi." : "Scanned document deleted.", "success");
        renderErp(root);
      } catch (e) { showToast(e.message, true); }
    };
    if ($("erpPAddBtn")) $("erpPAddBtn").onclick = () => erpPost("/api/erp/parties", {
      name: $("erpPName").value, party_type: $("erpPType").value, tax_id: $("erpPTax").value,
      payment_terms_days: Number($("erpPTerms").value || 30), phone: $("erpPPhone").value,
      email: $("erpPMail").value, iban: $("erpPIban").value,
    });
    root.querySelectorAll(".erp-del-party").forEach((b) => { b.onclick = () => erpPost("/api/erp/parties/delete", { id: Number(b.dataset.id) }, isTr ? "Cari silindi." : "Account deleted."); });

    if ($("erpPoAddBtn")) $("erpPoAddBtn").onclick = () => erpPost("/api/erp/purchase-orders", {
      supplier_name: $("erpPoSup").value, sku: $("erpPoSku").value, item_name: $("erpPoItem").value,
      qty: Number($("erpPoQty").value || 1), unit_cost: Number($("erpPoCost").value || 0),
      vat_rate: Number($("erpPoVat").value || 20), expected_date: $("erpPoDate").value,
    });
    root.querySelectorAll(".erp-rec-po").forEach((b) => { b.onclick = () => erpPost("/api/erp/purchase-orders/receive", { id: Number(b.dataset.id) }, isTr ? "Mal kabul yapıldı, stok ve gider güncellendi." : "PO received."); });
    root.querySelectorAll(".erp-del-po").forEach((b) => { b.onclick = () => erpPost("/api/erp/purchase-orders/delete", { id: Number(b.dataset.id) }); });

    if ($("erpFromQBtn")) $("erpFromQBtn").onclick = () => erpPost("/api/erp/invoices/from-quote", { quote_id: Number($("erpQSel").value) }, isTr ? "Teklif faturaya dönüştürüldü." : "Converted quote to invoice.");
    if ($("erpIAddBtn")) $("erpIAddBtn").onclick = () => erpPost("/api/erp/invoices", {
      customer_name: $("erpICust").value, subtotal: Number($("erpISub").value || 0), vat_rate: Number($("erpIVat").value || 20),
    });
    root.querySelectorAll(".erp-pay-inv").forEach((b) => { b.onclick = () => erpPost("/api/erp/invoices/status", { id: Number(b.dataset.id), status: "Ödendi" }, isTr ? "Fatura ödendi ve kasaya gelir işlendi." : "Marked paid & recorded income."); });
    root.querySelectorAll(".erp-del-inv").forEach((b) => { b.onclick = () => erpPost("/api/erp/invoices/delete", { id: Number(b.dataset.id) }); });

    if ($("erpFAddBtn")) $("erpFAddBtn").onclick = () => erpPost("/api/erp/finance", {
      entry_type: $("erpFType").value, category: $("erpFCat").value, amount: Number($("erpFAmt").value || 0),
      description: $("erpFDesc").value, party_name: $("erpFParty").value, account_method: $("erpFMethod").value, entry_date: $("erpFDate").value,
    });
    root.querySelectorAll(".erp-del-fin").forEach((b) => { b.onclick = () => erpPost("/api/erp/finance/delete", { id: Number(b.dataset.id) }); });

    if ($("erpEAddBtn")) $("erpEAddBtn").onclick = () => erpPost("/api/erp/employees", {
      full_name: $("erpEName").value, department: $("erpEDept").value, position: $("erpERole").value, salary: Number($("erpESal").value || 0),
    });
    root.querySelectorAll(".erp-leave-emp").forEach((b) => { b.onclick = () => erpPost("/api/erp/employees/leave", { id: Number(b.dataset.id), delta_days: 1 }); });
    root.querySelectorAll(".erp-pay-emp").forEach((b) => { b.onclick = () => erpPost("/api/erp/employees/payroll", { id: Number(b.dataset.id) }, isTr ? "Maaş gideri kasaya işlendi." : "Salary recorded."); });
    root.querySelectorAll(".erp-del-emp").forEach((b) => { b.onclick = () => erpPost("/api/erp/employees/delete", { id: Number(b.dataset.id) }); });

    if ($("erpWAddBtn")) $("erpWAddBtn").onclick = () => erpPost("/api/erp/work-orders", {
      product_name: $("erpWName").value, sku: $("erpWSku").value, target_qty: Number($("erpWQty").value || 1), due_date: $("erpWDate").value,
    });
    root.querySelectorAll(".erp-done-wo").forEach((b) => { b.onclick = () => erpPost("/api/erp/work-orders/complete", { id: Number(b.dataset.id) }, isTr ? "Üretim tamamlandı ve mamul stok eklendi." : "Work order completed."); });
    root.querySelectorAll(".erp-del-wo").forEach((b) => { b.onclick = () => erpPost("/api/erp/work-orders/delete", { id: Number(b.dataset.id) }); });
  }

  // ── 14. Advanced Settings, Brand Logo Studio & Performance Hub ──
  function renderSettings(root) {
    const bs = state.bootstrap;
    const isTr = currentLang() === "tr";
    const comp = bs.active_company;
    const prof = activeProfile();
    const keys = bs.api_keys || {};
    const health = bs.db_health || {};
    const auth = bs.auth || {};
    const perfPrefs = (bs.ui_prefs && bs.ui_prefs.perf_prefs) || {};
    const plan = auth.plan || { tier: "free", seat_limit: 5, seats_used: (auth.users || []).filter((u) => u.is_active !== 0).length, free_limit: 5 };
    const seatPct = Math.min(100, Math.round(((plan.seats_used || 0) / Math.max(1, plan.seat_limit || 5)) * 100));
    const tblCounts = health.tables || {};
    const mailPresets = bs.mail_provider_presets || [];
    const tab = state.settingsTab || "company";
    const logoUrl = `/api/company-logo?company=${encodeURIComponent(comp)}&v=${state.logoVersion}`;
    const hasCustomLogo = Boolean(prof.logo_local);
    const lStats = state.lastLogoStats;
    const pStats = state.lastPerfStats;
    const optRes = state.lastOptimizeRes;
    const swatches = ["#5b7cfa", "#0e4a9e", "#38bdf8", "#3f56c9", "#6e90c9", "#1e293b", "#7c72d8"];

    const tabs = [
      { id: "company", label: isTr ? "Şirket & Logo" : "Company & Logo" },
      { id: "mail", label: isTr ? "E-posta & Şablon" : "Mail & Templates" },
      { id: "performance", label: isTr ? "Performans & Bellek" : "Performance & Memory" },
      { id: "ai", label: isTr ? "Yapay Zeka" : "AI Models" },
      { id: "team", label: isTr ? "Ekip & Güvenlik" : "Team & Security" },
      { id: "database", label: isTr ? "Veritabanı & Yedek" : "Database & Backup" },
    ];

    const uploadLogoFile = (file, targetCompany) => {
      if (!file) return;
      const reader = new FileReader();
      reader.onload = async () => {
        try {
          const res = await apiPost("/api/profiles/upload-logo", {
            company: targetCompany || comp,
            filename: file.name,
            data_url: reader.result,
          });
          state.bootstrap = res.bootstrap;
          state.logoVersion += 1;
          state.lastLogoStats = res.logo_stats || null;
          const ls = res.logo_stats;
          const msg = ls && ls.orig_bytes
            ? (isTr
                ? `Logo yüklendi ve sıkıştırıldı: ${(ls.orig_bytes / 1024).toFixed(0)} KB -> ${(ls.saved_bytes / 1024).toFixed(1)} KB (${ls.width ? `${ls.width}x${ls.height} ` : ""}${ls.format})`
                : `Logo uploaded & compressed: ${(ls.orig_bytes / 1024).toFixed(0)} KB -> ${(ls.saved_bytes / 1024).toFixed(1)} KB`)
            : (isTr ? "Şirket logosu güncellendi." : "Company logo updated.");
          showToast(msg, "success");
          updateChrome();
          renderSettings(root);
        } catch (e) {
          showToast(e.message, true);
        }
      };
      reader.readAsDataURL(file);
    };

    const loadPerfStats = async (silent) => {
      try {
        state.lastPerfStats = await apiGet("/api/system/performance");
        if (state.settingsTab === "performance" && !silent) renderSettings(root);
      } catch (e) {
        if (!silent) showToast(e.message, true);
      }
    };

    let bodyHtml = "";

    if (tab === "company") {
      bodyHtml = `
        <div class="card">
          <div class="card-head" style="flex-wrap:wrap;gap:8px">
            <div>
              <h3 class="card-title">${isTr ? "Marka Logosu & Görsel Kimlik" : "Brand Logo & Visual Identity"}</h3>
              <p class="status-note" style="margin-top:2px">${isTr ? "Yüklenen logolar otomatik olarak en fazla 384x384 boyutuna küçültülür, EXIF verisi temizlenir ve düşük bellek için sıkıştırılır." : "Uploaded logos are auto-resized to max 384x384, stripped of metadata, and compressed for low memory."}</p>
            </div>
            <span class="badge ${hasCustomLogo ? "badge-ok" : "badge-info"}">${hasCustomLogo ? (isTr ? "Özel Logo Aktif" : "Custom Logo") : (isTr ? "Monogram Aktif" : "Monogram Fallback")}</span>
          </div>

          <div class="logo-studio">
            <label id="stLogoDropzone" class="logo-dropzone" tabindex="0">
              <div class="logo-dropzone-icon">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="17 8 12 3 7 8"></polyline><line x1="12" y1="3" x2="12" y2="15"></line></svg>
              </div>
              <div class="logo-dropzone-title">${isTr ? "Logo Sürükle & Bırak veya Dosya Seç" : "Drag & Drop Logo or Click to Browse"}</div>
              <div class="logo-dropzone-sub">PNG, JPG, WEBP, SVG &middot; ${isTr ? "Maks 4 MB, otomatik sıkıştırma" : "Max 4 MB, auto-compressed"}</div>
              <input id="stLogoFile" type="file" accept=".png,.jpg,.jpeg,.webp,.svg" class="sr-only" />
              ${lStats ? `<div class="logo-stats-pill">${isTr ? "Son optimizasyon" : "Last optimized"}: ${(lStats.orig_bytes / 1024).toFixed(0)} KB &rarr; ${(lStats.saved_bytes / 1024).toFixed(1)} KB (-${lStats.saved_pct}%)</div>` : ""}
            </label>

            <div>
              <div class="logo-previews">
                <div class="logo-preview-tile light">
                  <img src="${logoUrl}" alt="${isTr ? "Açık Zemin Önizleme" : "Light preview"}" />
                  <span class="logo-preview-label">${isTr ? "Açık Zemin / PDF" : "Light / PDF"}</span>
                </div>
                <div class="logo-preview-tile dark">
                  <img src="${logoUrl}" alt="${isTr ? "Koyu Zemin Önizleme" : "Dark preview"}" />
                  <span class="logo-preview-label">${isTr ? "Koyu Menü" : "Dark Sidebar"}</span>
                </div>
              </div>
              <div class="toolbar-row" style="margin-top:10px;justify-content:space-between">
                <button id="stLogoResetBtn" class="btn btn-secondary btn-sm" type="button">${isTr ? "Monograma Sıfırla" : "Reset to Monogram"}</button>
                <span class="approval-meta">${esc(prof.display_name || comp)}</span>
              </div>
            </div>
          </div>

          <div class="form-grid">
            <label>${isTr ? "Şirket Görünen Adı" : "Display Name"}<input id="stName" type="text" value="${esc(prof.display_name || "")}" /></label>
            <label>${isTr ? "Marka Rengi" : "Brand Color"}
              <div style="display:flex;gap:6px;align-items:center">
                <input id="stColorPicker" type="color" value="${esc(/^#[0-9a-fA-F]{6}$/.test(prof.color || "") ? prof.color : "#0891b2")}" style="width:42px;padding:2px;height:34px" />
                <input id="stColor" type="text" value="${esc(prof.color || "#0891b2")}" style="flex:1" />
              </div>
              <div class="logo-swatch-row">
                ${swatches.map((hex) => `<button type="button" class="logo-swatch ${String(prof.color || "").toLowerCase() === hex.toLowerCase() ? "is-selected" : ""}" data-hex="${hex}" style="background:${hex}" title="${hex}" aria-label="${hex}"></button>`).join("")}
              </div>
            </label>
            <label>${isTr ? "Şube / Dükkan Türü" : "Store / Branch Type"}
              <select id="stStoreType">
                ${[
                  ["Merkez", isTr ? "Merkez" : "HQ"],
                  ["Şube", isTr ? "Şube" : "Branch"],
                  ["Mağaza / Dükkan", isTr ? "Mağaza / Dükkan" : "Store / Shop"],
                  ["Depo", isTr ? "Depo" : "Warehouse"],
                  ["E-Ticaret", isTr ? "E-Ticaret" : "E-Commerce"],
                ].map(([val, lbl]) => `<option value="${val}" ${(prof.store_type || "Merkez") === val ? "selected" : ""}>${lbl}</option>`).join("")}
              </select>
            </label>
            <label>${isTr ? "Logo URL (E-posta Yedek)" : "Public Logo URL (Email Fallback)"}<input id="stLogoUrl" type="url" value="${esc(prof.logo_url || "")}" placeholder="https://example.com/logo.png" /></label>
            <label>${isTr ? "Telefon" : "Phone"}<input id="stPhone" type="text" value="${esc(prof.phone || "")}" /></label>
            <label>${isTr ? "Web Sitesi" : "Website"}<input id="stWeb" type="text" value="${esc(prof.website || "")}" /></label>
            <label>${isTr ? "Vergi Dairesi" : "Tax Office"}<input id="stTaxOffice" type="text" value="${esc(prof.tax_office || "")}" placeholder="${isTr ? "Örn. Beşiktaş VD" : "Tax office"}" /></label>
            <label>${isTr ? "Vergi No / VKN" : "Tax ID / VKN"}<input id="stTaxId" type="text" value="${esc(prof.tax_id || "")}" placeholder="1234567890" /></label>
            <label>${isTr ? "MERSİS / Sicil No" : "Registration / MERSİS"}<input id="stMersis" type="text" value="${esc(prof.mersis_no || "")}" /></label>
            <label>${isTr ? "Adres" : "Address"}<input id="stAddr" type="text" value="${esc(prof.address || "")}" /></label>
          </div>
          <label class="full-label">${isTr ? "Banka / IBAN (PDF Teklifte görünür)" : "Bank / IBAN"}<input id="stIban" type="text" value="${esc(prof.iban || "")}" placeholder="TR00 0000 0000 0000 0000 0000 00" /></label>

          <div class="toolbar-row" style="margin-top:12px">
            <button id="stSaveProfBtn" class="btn btn-primary" type="button">${esc(tr("settings_save_profile", "Save Company Profile"))}</button>
            <span class="approval-meta">${isTr ? "Verileriniz yalnızca bu bilgisayarda yerel olarak saklanır." : "Stored locally on this machine only."}</span>
          </div>
        </div>

        <div class="card" style="margin-top:14px">
          <div class="card-head" style="flex-wrap:wrap;gap:8px">
            <h3 class="card-title">${isTr ? "Kayıtlı Şirket, Şube & Dükkanlar" : "Saved Companies, Branches & Stores"}</h3>
            <span class="badge badge-info">${Object.keys(bs.profiles || {}).length}</span>
          </div>
          <div class="toolbar-row" style="margin-bottom:10px">
            <input id="stNewProfileName" type="text" placeholder="${isTr ? "Yeni şirket / şube / dükkan adı" : "New company / store name"}" style="flex:1;min-width:200px" />
            <button id="stCreateProfBtn" class="btn btn-teal btn-sm" type="button">${esc(tr("settings_new_profile", "+ New Profile"))}</button>
          </div>
          <div class="table-wrap">
            <table class="op-table">
              <thead><tr><th>Logo</th><th>${isTr ? "Şirket / Dükkan" : "Company / Store"}</th><th>${isTr ? "Tür" : "Type"}</th><th>${isTr ? "VKN" : "Tax ID"}</th><th>${isTr ? "İşlem" : "Action"}</th></tr></thead>
              <tbody>
                ${Object.entries(bs.profiles || {}).map(([pn, pv]) => `<tr>
                  <td style="width:48px"><img src="/api/company-logo?company=${encodeURIComponent(pn)}&v=${state.logoVersion}" alt="" style="width:32px;height:32px;border-radius:8px;object-fit:contain;border:1px solid #e2e8f0;background:#fff" /></td>
                  <td><strong>${esc(pv.display_name || pn)}</strong>${pn === comp ? ` <span class="badge badge-ok">${isTr ? "Aktif" : "Active"}</span>` : ""}</td>
                  <td>${esc(pv.store_type || "Merkez")}</td>
                  <td>${esc(pv.tax_id || "-")}</td>
                  <td>
                    <div style="display:flex;gap:4px;flex-wrap:wrap">
                      <label class="btn btn-secondary btn-sm" style="cursor:pointer">
                        ${isTr ? "Logo" : "Logo"}
                        <input type="file" class="sr-only prof-logo-file" data-comp="${esc(pn)}" accept=".png,.jpg,.jpeg,.webp,.svg" />
                      </label>
                      ${pn !== comp ? `<button type="button" class="btn btn-secondary btn-sm prof-sel-btn" data-comp="${esc(pn)}">${isTr ? "Seç" : "Use"}</button>` : ""}
                      ${Object.keys(bs.profiles || {}).length > 1 ? `<button type="button" class="btn btn-danger btn-sm prof-del-btn" data-comp="${esc(pn)}">${isTr ? "Sil" : "Del"}</button>` : ""}
                    </div>
                  </td>
                </tr>`).join("")}
              </tbody>
            </table>
          </div>
        </div>
      `;
    } else if (tab === "mail") {
      bodyHtml = `
        <div class="card">
          <div class="card-head">
            <h3 class="card-title" style="display:flex;align-items:center">${isTr ? "E-posta Sunucu & İmza Ayarları" : "Mail Server & Signature Settings"}<button type="button" class="cfg-help-btn" data-tip="${esc(isTr ? "Zoho, Gmail veya Office 365 seçin; sunucu/port otomatik dolar. Normal şifre yerine sağlayıcı panelinden 'Uygulama Şifresi' alıp yapıştırın ve 'SMTP Test' ile doğrulayın." : "Pick a preset (Zoho, Gmail, Office 365) to auto-fill host/port. Use an App Password instead of your login password, then click Test SMTP.")}" aria-label="?">?</button></h3>
            <span class="badge badge-info">${esc(comp)}</span>
          </div>
          <div class="preset-bar">
            <span class="preset-bar-label">${esc(tr("preset_label", "Mail Provider Preset"))} &mdash; <span style="font-weight:500;color:#4b5768">${esc(tr("preset_apply_hint", "Selecting a preset auto-fills SMTP Host, Port, and IMAP Host."))}</span></span>
            ${mailPresets.map((p) => `<button type="button" class="preset-chip mail-preset-btn" data-preset="${esc(p.id)}" title="${esc(p.note || "")}">${esc(p.label)}</button>`).join("")}
          </div>
          <div class="form-grid">
            <label>${isTr ? "SMTP E-posta (Gönderen Adres)" : "SMTP Email (From Address)"}<input id="stMail" type="email" value="${esc(prof.smtp_email || "")}" /></label>
            <label>${isTr ? "SMTP Kullanıcı Adı (opsiyonel)" : "SMTP Username (optional)"}<input id="stSmtpUser" type="text" value="${esc(prof.smtp_username || "")}" placeholder="${isTr ? "Boşsa e-posta adresi kullanılır" : "Defaults to SMTP email"}" /></label>
            <label>${isTr ? "SMTP Uygulama Şifresi" : "SMTP Password"} (${esc(prof.smtp_password_hint || (isTr ? "kayıtlı değil" : "unset"))})
              <input id="stPass" type="password" placeholder="${isTr ? "Değiştirmek için girin" : "Leave blank to keep existing"}" />
            </label>
            <label>SMTP Host<input id="stSmtpHost" type="text" value="${esc(prof.smtp_host || "")}" placeholder="mail.alanadiniz.com" /></label>
            <label>SMTP Port<input id="stSmtpPort" type="number" value="${esc(prof.smtp_port || 465)}" /></label>
            <label>IMAP Host<input id="stImapHost" type="text" value="${esc(prof.imap_host || "")}" /></label>
            <label>${isTr ? "Varsayılan Mail Formatı" : "Default Mail Format"}
              <select id="stMailFmt">
                <option value="clean_logo" ${(prof.default_mail_format || "clean_logo") === "clean_logo" ? "selected" : ""}>${isTr ? "Logolu Kurumsal" : "Clean Logo HTML"}</option>
                <option value="minimal" ${prof.default_mail_format === "minimal" ? "selected" : ""}>${isTr ? "Sade Metin" : "Minimal Plain"}</option>
              </select>
            </label>
          </div>
          <label class="full-label">${isTr ? "Roundcube / Webmail Adresi (isteğe bağlı, Mail Stüdyosu'nda kısayol açar)" : "Roundcube / Webmail URL (optional shortcut in Mail Studio)"}
            <input id="stWebmailUrl" type="url" value="${esc(prof.webmail_url || "")}" placeholder="${isTr ? "https://webmail.alanadiniz.com" : "https://webmail.yourdomain.com"}" />
          </label>
          <label class="full-label">${isTr ? "E-posta İmza Başlığı" : "Signature Title"}<input id="stSig" type="text" value="${esc(prof.signature_title || "")}" /></label>
          <label class="full-label">${isTr ? "E-posta İmza Metni" : "Signature Body"}<textarea id="stSigText" rows="3">${esc(prof.signature_text || "")}</textarea></label>
          <div class="toolbar-row" style="margin-top:12px">
            <button id="stSaveMailBtn" class="btn btn-primary" type="button">${isTr ? "E-posta Ayarlarını Kaydet" : "Save Mail Settings"}</button>
            <button id="stSmtpTestBtn" class="btn btn-teal btn-sm" type="button">${esc(tr("settings_test_smtp", "Test SMTP Login"))}</button>
            <button id="stImapTestBtn" class="btn btn-secondary btn-sm" type="button">${esc(tr("settings_test_imap", "Test IMAP Login"))}</button>
          </div>
        </div>
      `;
    } else if (tab === "performance") {
      const mem = (pStats && pStats.memory) || {};
      const dbS = (pStats && pStats.db) || {};
      const cS = (pStats && pStats.caches) || {};
      const staticS = cS.static || {};
      const mapsS = cS.maps || {};
      const logosS = cS.logos || {};
      bodyHtml = `
        <div class="card">
          <div class="card-head" style="flex-wrap:wrap;gap:8px">
            <div>
              <h3 class="card-title" style="display:flex;align-items:center">${isTr ? "Performans & Bellek Optimizasyonu" : "Performance & Memory Optimization"}<button type="button" class="cfg-help-btn" data-tip="${esc(isTr ? "Düşük RAM modunu eski/hafif bilgisayarlar için açabilirsiniz. 'Belleği Optimize Et' aktif önbellekleri temizler ve açılışta otomatik bakım tercihi kaydeder." : "Enable Low-Memory mode on lighter laptops. Click Optimize to trim caches and optionally run maintenance automatically on launch.")}" aria-label="?">?</button></h3>
              <p class="status-note" style="margin-top:2px">${isTr ? "Uygulama bellek kullanımı, veritabanı havuzu ve önbellekleri canlı izleyin; tek tıkla belleği boşaltıp hızlandırın." : "Monitor live memory usage, database pool, and caches; reclaim memory in one click."}</p>
            </div>
            <button id="stPerfRefreshBtn" class="btn btn-secondary btn-sm" type="button">${isTr ? "Ölçümü Yenile" : "Refresh Metrics"}</button>
          </div>

          <div class="perf-kpi-grid">
            <div class="perf-kpi-card">
              <div class="perf-kpi-label">${isTr ? "Aktif Bellek (RAM)" : "Process RAM (RSS)"}</div>
              <div class="perf-kpi-val">${mem.rss_mb != null ? `${mem.rss_mb} MB` : "..."}</div>
              <div class="perf-kpi-sub">${isTr ? "Tepe" : "Peak"}: ${mem.peak_mb != null ? `${mem.peak_mb} MB` : "-"}</div>
            </div>
            <div class="perf-kpi-card">
              <div class="perf-kpi-label">${isTr ? "Yerel Veritabanı" : "Local Database"}</div>
              <div class="perf-kpi-val">${dbS.size_kb != null ? `${dbS.size_kb} KB` : `${health.size_kb || 0} KB`}</div>
              <div class="perf-kpi-sub">${isTr ? "Önbellek" : "Buffer"}: ${dbS.wal_kb || 0} KB &middot; ${isTr ? "Havuz" : "Pool"}: ${dbS.pool_idle || 0}/${dbS.pool_max || 4}</div>
            </div>
            <div class="perf-kpi-card">
              <div class="perf-kpi-label">${isTr ? "Statik & Logo Önbellek" : "Static & Logo Cache"}</div>
              <div class="perf-kpi-val">${((staticS.total_kb || 0) + (logosS.mem_kb || 0)).toFixed(1)} KB</div>
              <div class="perf-kpi-sub">${isTr ? "Dosya" : "Assets"}: ${staticS.entries || 0} &middot; Logo: ${logosS.mem_entries || 0} (${logosS.disk_kb || 0} KB disk)</div>
            </div>
            <div class="perf-kpi-card">
              <div class="perf-kpi-label">${isTr ? "Harita Önbelleği" : "Maps Cache"}</div>
              <div class="perf-kpi-val">${mapsS.size_kb != null ? `${mapsS.size_kb} KB` : "0 KB"}</div>
              <div class="perf-kpi-sub">${mapsS.valid != null ? mapsS.valid : ((bs.cache_stats && bs.cache_stats.valid) || 0)} / ${mapsS.max_entries || 500} ${isTr ? "kayıt" : "entries"}</div>
            </div>
          </div>

          <div class="toolbar-row" style="flex-wrap:wrap">
            <button id="stOptQuickBtn" class="btn btn-primary" type="button">${isTr ? "Hızlı Bellek Temizle & Hızlandır" : "Quick Optimize & Free RAM"}</button>
            <button id="stOptVacuumBtn" class="btn btn-teal btn-sm" type="button">${isTr ? "Veritabanını Sıkıştır & Temizle" : "Compact & Clean Database"}</button>
            <button id="stClearCacheBtn" class="btn btn-secondary btn-sm" type="button">${isTr ? "Tüm Önbellekleri Temizle" : "Clear All Caches"}</button>
          </div>

          ${optRes ? `<div class="card card-subtle perf-opt-done" style="margin-top:12px">
            <strong class="perf-opt-done-title">${isTr ? "Optimizasyon tamamlandı" : "Optimization complete"} (${optRes.elapsed_ms} ms)</strong>
            <div class="approval-meta perf-opt-done-meta" style="margin-top:2px">
              RAM: ${optRes.before_rss_mb} MB &rarr; ${optRes.after_rss_mb} MB &middot;
              GC: ${optRes.gc_collected} &middot;
              ${isTr ? "Veritabanı" : "Database"}: ${(((optRes.db && optRes.db.before_kb) || 0) + ((optRes.db && optRes.db.wal_before_kb) || 0)).toFixed(1)} KB &rarr; ${(((optRes.db && optRes.db.after_kb) || 0) + ((optRes.db && optRes.db.wal_after_kb) || 0)).toFixed(1)} KB
              (${isTr ? "Önbellek" : "Buffer"}: ${(optRes.db && optRes.db.wal_after_kb) || 0} KB)
              ${(optRes.db && optRes.db.vacuumed) ? " (VACUUM)" : ""}
            </div>
          </div>` : ""}

          <div class="perf-toggle-list">
            <label class="perf-toggle-item">
              <div><strong>${isTr ? "Hafif Bellek Modu" : "Low Memory Mode"}</strong><span>${isTr ? "Sohbet geçmişini ve animasyonları sınırlar, düşük RAM cihazlarda akıcı çalışır." : "Caps history & disables heavy effects for minimal RAM."}</span></div>
              <input id="pfLowMem" type="checkbox" ${perfPrefs.low_memory_mode ? "checked" : ""} />
            </label>
            <label class="perf-toggle-item">
              <div><strong>${isTr ? "Kompakt Tablolar" : "Compact Tables"}</strong><span>${isTr ? "Daha dar boşluklarla ekranda aynı anda daha fazla kayıt gösterir." : "Tighter cell padding to display more rows at once."}</span></div>
              <input id="pfCompact" type="checkbox" ${perfPrefs.compact_tables ? "checked" : ""} />
            </label>
            <label class="perf-toggle-item">
              <div><strong>${isTr ? "Animasyonları Kapat" : "Disable UI Animations"}</strong><span>${isTr ? "Geçiş efektlerini kapatarak anlık tepki süresi sağlar." : "Removes transitions for instant UI responsiveness."}</span></div>
              <input id="pfNoAnim" type="checkbox" ${perfPrefs.disable_animations ? "checked" : ""} />
            </label>
            <label class="perf-toggle-item">
              <div><strong>${isTr ? "Açılışta Otomatik Optimize Et" : "Auto-Optimize on Startup"}</strong><span>${isTr ? "Program her açıldığında önbellek temizliği ve bellek küçültme uygular." : "Runs database cleanup and memory shrink at startup."}</span></div>
              <input id="pfAutoOpt" type="checkbox" ${perfPrefs.auto_optimize_on_start ? "checked" : ""} />
            </label>
          </div>
          <div class="toolbar-row" style="margin-top:12px">
            <button id="stSavePerfPrefsBtn" class="btn btn-primary btn-sm" type="button">${isTr ? "Performans Tercihlerini Kaydet" : "Save Performance Preferences"}</button>
          </div>
        </div>
      `;
    } else if (tab === "ai") {
      bodyHtml = `
        <div class="card">
          <div class="card-head" style="flex-wrap:wrap;gap:8px">
            <h3 class="card-title" style="display:flex;align-items:center">${esc(tr("settings_openrouter", "OpenRouter AI Models"))}<button type="button" class="cfg-help-btn" data-tip="${esc(isTr ? "OpenRouter, OpenAI veya başka sağlayıcıdan API anahtarınızı yapıştırıp kaydedin. Anahtarınız yalnızca bu bilgisayarda yerel tutulur, GitHub'a asla gitmez." : "Paste your OpenRouter, OpenAI, or compatible key and save. Keys stay strictly local on this PC and never leave in code or commits.")}" aria-label="?">?</button></h3>
            <button id="stGoIntBtn" class="btn btn-secondary btn-sm" type="button">${isTr ? "Entegrasyon Merkezini Aç" : "Open Integrations"}</button>
          </div>
          <p class="status-note" style="margin-bottom:10px">${isTr ? "Yapay zeka anahtarlarınız yalnızca bilgisayarınızda tutulur. Entegrasyonlar sekmesinden tek tek de ayarlayabilirsiniz." : "AI keys stay local on this computer. You can also configure each provider from Integrations."}</p>
          ${Object.entries(keys)
            .map(([role, info]) => `<div class="card card-subtle" style="margin-bottom:10px">
              <div class="card-head" style="margin-bottom:6px">
                <strong>${esc(role.toUpperCase())}</strong>
                <span class="badge ${info.has_key ? "badge-ok" : ""}">${esc(info.key_hint || (isTr ? "Ayarlanmadı" : "Not set"))}</span>
              </div>
              <div class="form-grid" style="margin-bottom:0">
                <label>Model<input class="ak-model" data-role="${esc(role)}" type="text" value="${esc(info.model || "")}" /></label>
                <label>API Key<input class="ak-key" data-role="${esc(role)}" type="password" placeholder="${isTr ? "Yeni API anahtarı..." : "New API key..."}" /></label>
              </div>
            </div>`).join("")}
          <div class="toolbar-row" style="margin-top:10px">
            <button id="stSaveKeysBtn" class="btn btn-primary" type="button">${esc(tr("settings_save_keys", "Save AI Models & Keys"))}</button>
            <button id="stTestKeyBtn" class="btn btn-teal" type="button">${esc(tr("settings_verify_seo", "Verify SEO Key"))}</button>
          </div>
        </div>
      `;
    } else if (tab === "team") {
      bodyHtml = `
        <div class="card">
          <div class="card-head" style="flex-wrap:wrap;gap:8px">
            <h3 class="card-title" style="display:flex;align-items:center">${esc(tr("plan_title", "Team Seats & Plan"))}<button type="button" class="cfg-help-btn" data-tip="${esc(isTr ? "Ücretsiz planda 5 aktif çalışan hesabı ekleyebilirsiniz. Eklediğiniz her kullanıcı Ekip Sohbeti ve Takvim Akış Planlayıcıda '@kullanici' olarak otomatik görünür." : "Free Core supports up to 5 active employee accounts. Every operator appears automatically as '@user' in Team Chat and the Calendar Flow Planner.")}" aria-label="?">?</button></h3>
            <span class="badge ${plan.tier === "pro" ? "badge-ok" : "badge-info"}">${esc(plan.tier === "pro" ? tr("plan_pro_badge", "Pro Plan") : tr("plan_free_badge", "Free (Max 5)"))}</span>
          </div>
          <div class="seat-meter-wrap">
            <div class="seat-meter-head">
              <span>${isTr ? "Aktif Çalışan Koltuğu" : "Active Employee Seats"}</span>
              <span>${plan.seats_used || 0} / ${plan.seat_limit || 5}</span>
            </div>
            <div class="seat-meter-track">
              <div class="seat-meter-fill ${(plan.seats_used || 0) >= (plan.seat_limit || 5) ? "full" : ""}" style="width:${seatPct}%"></div>
            </div>
          </div>
          <p class="status-note">${isTr ? "Ücretsiz sürümde en fazla 5 aktif çalışan aynı paneli paylaşabilir. 5 üzeri ekip için Pro lisans gereklidir. Çoklu kullanıcı paylaşımından önce Giriş Kilidi'ni açın." : "Free tier allows up to 5 active employees. Upgrade to Pro for larger teams. Enable Login Lock before sharing access."}</p>
          <div class="toolbar-row" style="margin:10px 0">
            <button id="stManageOpsBtn" class="btn btn-primary btn-sm" type="button">${esc(tr("settings_manage_ops", "Sign In / Add Operator"))}</button>
            <button id="stProPlanBtn" class="btn btn-teal btn-sm" type="button">${esc(tr("plan_upgrade_btn", "Upgrade / License"))}</button>
            <button id="stToggleLockBtn" class="btn btn-secondary btn-sm" type="button">${esc(auth.auth_required ? tr("settings_toggle_lock_off", "Disable Login Lock") : tr("settings_toggle_lock_on", "Enable Login Lock"))}</button>
            <button id="stRegModeBtn" class="btn btn-secondary btn-sm" type="button">${auth.registration_mode === "admin_only" ? (isTr ? "Kayıt: Sadece Admin" : "Signup: Admin Only") : (isTr ? "Kayıt: Açık" : "Signup: Open")}</button>
            <button id="stEmailOnlyBtn" class="btn btn-secondary btn-sm" type="button">${auth.email_only_auth ? (isTr ? "Doğrulama: Sadece Yetkili E-posta" : "Auth: Allowlist Only") : (isTr ? "Doğrulama: Standart + E-posta" : "Auth: Password + Email")}</button>
            ${auth.signed_in_user ? `<button id="stSignOutBtn" class="btn btn-danger btn-sm" type="button">${esc(tr("settings_sign_out", "Sign Out"))} (${esc(auth.signed_in_user.username)})</button>` : ""}
          </div>

          <div class="card card-subtle" style="margin:12px 0">
            <div class="card-head" style="margin-bottom:8px;flex-wrap:wrap;gap:6px">
              <strong style="display:flex;align-items:center">${isTr ? "Yetkili E-posta Giriş Listesi (Ana Admin)" : "Authorized Email Login Allowlist (Admin)"}<button type="button" class="cfg-help-btn" data-tip="${esc(isTr ? "Buraya eklediğiniz e-posta adresleri 'E-posta Doğrulama' sekmesinden 6 haneli tek kullanımlık kod alıp yerel paneli açabilir. Kodların ulaşması için Ayarlar → E-posta bölümünden SMTP / Roundcube ayarlarınızı kaydedin." : "Emails listed here can sign in via the Email Verification tab using a 6-digit single-use code sent through your configured SMTP / Roundcube server.")}" aria-label="?">?</button></strong>
              <span class="badge badge-info">${(auth.authorized_emails || []).length}</span>
            </div>
            <div class="toolbar-row" style="margin-bottom:8px;flex-wrap:wrap">
              <input id="alEmail" type="email" placeholder="${isTr ? "calisan@sirketiniz.com" : "employee@company.com"}" style="flex:1;min-width:185px" />
              <input id="alName" type="text" placeholder="${isTr ? "Ad Soyad" : "Full name"}" style="width:140px" />
              <input id="alDept" type="text" placeholder="${isTr ? "Departman" : "Department"}" style="width:125px" />
              <select id="alRole" style="width:110px">
                <option value="member">${isTr ? "Çalışan" : "Member"}</option>
                <option value="admin">${isTr ? "Yönetici" : "Admin"}</option>
              </select>
              <button id="alAddBtn" type="button" class="btn btn-teal btn-sm">${isTr ? "+ E-posta Yetkilendir" : "+ Authorize Email"}</button>
            </div>
            ${(auth.authorized_emails || []).length ? `
              <div class="table-wrap">
                <table class="op-table">
                  <thead><tr><th>${isTr ? "E-posta" : "Email"}</th><th>${isTr ? "Rol / Dept" : "Role / Dept"}</th><th>${isTr ? "Durum" : "Status"}</th><th>${isTr ? "İşlem" : "Actions"}</th></tr></thead>
                  <tbody>
                    ${(auth.authorized_emails || []).map((em) => {
                      const stCls = em.status === "active" ? "badge-ok" : (em.status === "revoked" ? "badge-danger" : "badge-info");
                      const stLbl = em.status === "active" ? (isTr ? "Doğrulandı" : "Verified") : (em.status === "revoked" ? (isTr ? "İptal" : "Revoked") : (isTr ? "Bekliyor" : "Pending"));
                      return `<tr>
                        <td><strong>${esc(em.email)}</strong><br/><span class="approval-meta">${esc(em.display_name || "-")}</span></td>
                        <td>${esc(em.role)} · ${esc(em.department || "General")}</td>
                        <td><span class="badge ${stCls}">${stLbl}</span></td>
                        <td><div style="display:flex;gap:4px;flex-wrap:wrap">
                          <button type="button" class="btn btn-secondary btn-sm al-send-btn" data-email="${esc(em.email)}">${isTr ? "Kod Gönder" : "Send Code"}</button>
                          <button type="button" class="btn btn-secondary btn-sm al-rev-btn" data-email="${esc(em.email)}" data-next="${em.status === "revoked" ? "pending" : "revoked"}">${em.status === "revoked" ? (isTr ? "Aç" : "Restore") : (isTr ? "İptal" : "Revoke")}</button>
                          <button type="button" class="btn btn-danger btn-sm al-del-btn" data-email="${esc(em.email)}">${isTr ? "Sil" : "Del"}</button>
                        </div></td>
                      </tr>`;
                    }).join("")}
                  </tbody>
                </table>
              </div>
            ` : `<div class="approval-meta" style="padding:6px 2px">${isTr ? "Henüz yetkilendirilmiş e-posta yok. Eklediğiniz kişiler sadece doğrulama koduyla giriş yapabilir." : "No authorized emails yet. Add employee emails above for verified OTP sign-in."}</div>`}
          </div>
          <div class="card" style="margin-bottom:12px">
            <div class="card-head" style="flex-wrap:wrap;gap:8px">
              <div>
                <h4 class="card-title" style="font-size:13.5px">${isTr ? "Çalışan Mesai & Mola Takibi (Yönetici Paneli)" : "Employee Shift & Break Monitor (Admin)"}</h4>
                <p class="status-note" style="margin-top:2px">${isTr ? "Çalışanların başlattığı 4/6/8 saatlik mesaileri, mola saatlerini ve gün sonu net sürelerini tek ekrandan izleyin." : "Monitor employee 4h/6h/8h shifts, break timestamps, and end-of-day net work totals."}</p>
              </div>
              <button id="stOpenWorktimeAdminBtn" type="button" class="btn btn-primary btn-sm">${isTr ? "Ekip Mesai Özetini Aç" : "Open Team Shift Monitor"}</button>
            </div>
          </div>
          ${(auth.users || []).length ? `
            <div class="table-wrap">
            <table class="op-table">
              <thead><tr><th>${isTr ? "Kullanıcı" : "Operator"}</th><th>${isTr ? "Departman" : "Dept"}</th><th>${isTr ? "Rol" : "Role"}</th><th>${isTr ? "Durum" : "Status"}</th><th>${isTr ? "Yönetim" : "Admin Actions"}</th></tr></thead>
              <tbody>
                ${(auth.users || []).map((u) => {
                  const active = u.is_active !== 0;
                  const isAdm = u.role === "admin";
                  return `<tr>
                    <td><strong>${esc(u.display_name || u.username)}</strong><br/><span class="approval-meta">@${esc(u.username)}</span></td>
                    <td>${esc(u.department || "General")}</td>
                    <td><span class="badge ${isAdm ? "badge-info" : "badge-muted"}">${isAdm ? (isTr ? "Yönetici" : "Admin") : (isTr ? "Çalışan" : "Member")}</span></td>
                    <td><span class="badge ${active ? "badge-ok" : "badge-danger"}">${active ? (isTr ? "Aktif" : "Active") : (isTr ? "Pasif" : "Inactive")}</span></td>
                    <td>
                      <div style="display:flex;gap:4px;flex-wrap:wrap">
                        <button type="button" class="btn btn-secondary btn-sm op-role-btn" data-user="${esc(u.username)}" data-next="${isAdm ? "member" : "admin"}">${isAdm ? (isTr ? "Üye Yap" : "Demote") : (isTr ? "Admin Yap" : "Make Admin")}</button>
                        <button type="button" class="btn btn-secondary btn-sm op-reset-btn" data-user="${esc(u.username)}">${isTr ? "Şifre" : "Reset PW"}</button>
                        <button type="button" class="btn btn-secondary btn-sm op-toggle-btn" data-user="${esc(u.username)}" data-next="${active ? "0" : "1"}">${active ? (isTr ? "Pasifleştir" : "Disable") : (isTr ? "Aktifleştir" : "Enable")}</button>
                        <button type="button" class="btn btn-danger btn-sm op-del-btn" data-user="${esc(u.username)}">${isTr ? "Sil" : "Del"}</button>
                      </div>
                    </td>
                  </tr>`;
                }).join("")}
              </tbody>
            </table>
            </div>` : `<div class="empty-box" style="margin-top:8px">${isTr ? "Henüz çalışan hesabı oluşturulmadı. İlk oluşturulan hesap Yönetici (Admin) olur." : "No operators yet. First created account becomes Admin."}</div>`}
          ${(auth.users || []).length ? `<div class="form-grid" style="margin-top:12px;padding-top:10px;border-top:1px solid #edf1f6">
              <label>${isTr ? "Çalışan Hesabı" : "Operator Account"}
                <select id="stOpUserSel">
                  ${(auth.users || []).map((u) => `<option value="${esc(u.username)}">${esc(u.display_name || u.username)} (@${esc(u.username)})</option>`).join("")}
                </select>
              </label>
              <label>${isTr ? "WhatsApp Telefon" : "WhatsApp Phone"}
                <input id="stOpPhone" type="text" value="${esc(((auth.users || [])[0] && (auth.users || [])[0].phone) || "")}" placeholder="+90 555 000 0000" />
              </label>
              <label>${isTr ? "Departman (Oto-Grup)" : "Department (Auto-Group)"}
                <input id="stOpDept" type="text" value="${esc(((auth.users || [])[0] && (auth.users || [])[0].department) || "General")}" placeholder="${isTr ? "Satış & Teklif" : "Sales & Outreach"}" />
              </label>
              <div style="display:flex;align-items:flex-end">
                <button id="stOpSaveBtn" class="btn btn-secondary btn-sm" style="width:100%" type="button">${isTr ? "Güncelle & Grupları Eşitle" : "Update Operator & Sync Groups"}</button>
              </div>
            </div>` : ""}
        </div>
      `;
    } else if (tab === "database") {
      if (state.dbBackups === null) {
        state.dbBackups = [];
        apiGet("/api/db/backups").then((r) => {
          state.dbBackups = r.backups || [];
          if (state.view === "settings" && state.settingsTab === "database") renderSettings(root);
        }).catch(() => {});
      }
      const baks = state.dbBackups || [];
      bodyHtml = `
        <div class="card">
          <div class="card-head" style="flex-wrap:wrap;gap:8px">
            <h3 class="card-title" style="display:flex;align-items:center">${esc(tr("settings_db_health", "Database Health & Verified Backups"))}<button type="button" class="cfg-help-btn" data-tip="${esc(isTr ? "Tüm verileriniz bu bilgisayarda yerel olarak tutulur. Düzenli aralıklarla 'Şimdi Yedekle' butonuna basarak doğrulanmış kopya alabilir, gerektiğinde dışa aktarabilirsiniz." : "All records stay strictly on this computer. Use Snapshot Now to save verified rolling backups anytime.")}" aria-label="?">?</button></h3>
            <span class="badge ${health.ok ? "badge-ok" : "badge-danger"}">${health.ok ? (isTr ? "SAĞLIKLI" : "HEALTHY") : (isTr ? "KONTROL GEREKLİ" : "CHECK NEEDED")}</span>
          </div>
          <div class="kv-list" style="margin-bottom:12px">
            <div class="kv-key">${isTr ? "Veritabanı Motoru" : "Storage Engine"}</div><div class="kv-val">${isTr ? "Yerel Veritabanı & Hızlı Tam Metin Arama" : "Local Database & Instant Full-Text Search"}</div>
            <div class="kv-key">${isTr ? "Veritabanı Dosyası" : "Database File"}</div><div class="kv-val">${esc(health.db_path || "crm_database.db")} (${health.size_kb || 0} KB)</div>
            <div class="kv-key">${isTr ? "Sayfa / Boşluk" : "Pages / Freelist"}</div><div class="kv-val">${health.page_count || 0} ${isTr ? "sayfa" : "pages"} &middot; ${health.freelist_count || 0} ${isTr ? "boş" : "free"} &middot; ${isTr ? "Havuz" : "Pool"} ${health.pool_idle || 0}/${health.pool_max || 4}</div>
            <div class="kv-key">${isTr ? "Kayıtlı Veri" : "Stored Records"}</div><div class="kv-val">${isTr ? "Müşteri" : "Leads"}: ${tblCounts.leads || 0} | ${isTr ? "Teklif" : "Quotes"}: ${tblCounts.quotes || 0} | ${isTr ? "Görev" : "Tasks"}: ${tblCounts.tasks || 0} | ${isTr ? "Kuyruk" : "Queue"}: ${tblCounts.mail_queue || 0} | Log: ${tblCounts.campaign_logs || 0}</div>
          </div>
          <div class="toolbar-row" style="margin-bottom:12px;flex-wrap:wrap">
            <button id="stSnapNowBtn" class="btn btn-teal btn-sm" type="button" data-tip="${isTr ? "quick_check doğrulamalı otomatik yerel yedek (rolling snapshot) oluşturur." : "Create a verified rolling local backup snapshot with integrity check."}">${isTr ? "Doğrulanmış Anlık Yedek Oluştur" : "Create Verified Snapshot"}</button>
            <div class="export-group">
              <a href="/api/export/database.db" class="btn btn-primary btn-sm">${isTr ? "Tam Yedek (.db)" : "Hot Backup (.db)"}</a>
              <a href="/api/export/crm.json" class="btn btn-secondary btn-sm">JSON</a>
              <a href="/api/export/crm.csv" class="btn btn-secondary btn-sm">CRM CSV</a>
              <a href="/api/export/crm.xlsx" class="btn btn-secondary btn-sm">CRM XLSX</a>
              <a href="/api/export/contacts.vcf" class="btn btn-secondary btn-sm">vCard (.vcf)</a>
            </div>
          </div>
          ${baks.length ? `
            <div class="table-wrap" style="margin-bottom:12px">
              <table class="op-table">
                <thead><tr><th>${isTr ? "Doğrulanmış Yedek Dosyası" : "Verified Snapshot"}</th><th>${isTr ? "Boyut" : "Size"}</th><th>${isTr ? "Tarih" : "Created"}</th></tr></thead>
                <tbody>
                  ${baks.map((b) => `<tr><td><span class="inv-mono">${esc(b.name)}</span></td><td>${b.size_kb} KB</td><td>${esc(b.created_at)}</td></tr>`).join("")}
                </tbody>
              </table>
            </div>
          ` : `<p class="approval-meta" style="margin-bottom:10px">${isTr ? "Henüz doğrulanmış yerel anlık yedek oluşturulmadı." : "No rolling local snapshots created yet."}</p>`}
          <div class="toolbar-row" style="margin-top:14px;padding-top:12px;border-top:1px solid #edf1f6">
            <button id="stReplayTourBtn" class="btn btn-secondary btn-sm" type="button">${esc(tr("settings_replay_tour", "Replay Guided Tour"))}</button>
          </div>
        </div>
      `;
    }

    root.innerHTML = `
      <div class="st-tabs" role="tablist" aria-label="${isTr ? "Ayarlar Bölümleri" : "Settings Sections"}">
        ${tabs.map((t) => `<button type="button" role="tab" aria-selected="${tab === t.id}" class="st-tab ${tab === t.id ? "active" : ""}" data-st-tab="${t.id}">${esc(t.label)}</button>`).join("")}
      </div>
      <div class="st-panel">${bodyHtml}</div>
    `;

    root.querySelectorAll("[data-st-tab]").forEach((btn) => {
      btn.onclick = () => {
        state.settingsTab = btn.dataset.stTab;
        renderSettings(root);
      };
    });

    if (tab === "company") {
      if ($("stColorPicker") && $("stColor")) {
        $("stColorPicker").oninput = () => { $("stColor").value = $("stColorPicker").value; };
        $("stColor").oninput = () => {
          if (/^#[0-9a-fA-F]{6}$/.test($("stColor").value)) $("stColorPicker").value = $("stColor").value;
        };
      }
      root.querySelectorAll(".logo-swatch").forEach((btn) => {
        btn.onclick = () => {
          const hex = btn.dataset.hex;
          if ($("stColor")) $("stColor").value = hex;
          if ($("stColorPicker")) $("stColorPicker").value = hex;
          root.querySelectorAll(".logo-swatch").forEach((s) => s.classList.toggle("is-selected", s === btn));
        };
      });
      const dz = $("stLogoDropzone");
      const fi = $("stLogoFile");
      if (fi) fi.onchange = (ev) => uploadLogoFile(ev.target.files && ev.target.files[0], comp);
      if (dz) {
        dz.addEventListener("keydown", (ev) => {
          if ((ev.key === "Enter" || ev.key === " ") && fi) { ev.preventDefault(); fi.click(); }
        });
        ["dragenter", "dragover"].forEach((evName) => {
          dz.addEventListener(evName, (ev) => { ev.preventDefault(); dz.classList.add("dragover"); });
        });
        ["dragleave", "drop"].forEach((evName) => {
          dz.addEventListener(evName, (ev) => { ev.preventDefault(); dz.classList.remove("dragover"); });
        });
        dz.addEventListener("drop", (ev) => {
          const f = ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files[0];
          if (f) uploadLogoFile(f, comp);
        });
      }
      root.querySelectorAll(".prof-logo-file").forEach((inp) => {
        inp.onchange = (ev) => uploadLogoFile(ev.target.files && ev.target.files[0], inp.dataset.comp);
      });
      $("stSaveProfBtn").onclick = async () => {
        try {
          const res = await apiPost("/api/profiles/save", {
            company: comp,
            display_name: $("stName").value,
            color: $("stColor").value,
            logo_url: $("stLogoUrl") ? $("stLogoUrl").value : "",
            phone: $("stPhone").value,
            website: $("stWeb").value,
            address: $("stAddr").value,
            store_type: $("stStoreType") ? $("stStoreType").value : "Merkez",
            tax_office: $("stTaxOffice") ? $("stTaxOffice").value : "",
            tax_id: $("stTaxId") ? $("stTaxId").value : "",
            mersis_no: $("stMersis") ? $("stMersis").value : "",
            iban: $("stIban") ? $("stIban").value : "",
          });
          state.bootstrap = res.bootstrap;
          state.logoVersion += 1;
          showToast(isTr ? "Şirket / şube profili kaydedildi." : "Company profile saved locally.", "success");
          updateChrome();
          renderSettings(root);
        } catch (e) { showToast(e.message, true); }
      };
      if ($("stLogoResetBtn")) {
        $("stLogoResetBtn").onclick = async () => {
          try {
            const res = await apiPost("/api/profiles/save", { company: comp, logo_reset: true });
            state.bootstrap = res.bootstrap;
            state.logoVersion += 1;
            state.lastLogoStats = null;
            showToast(isTr ? "Logo varsayılan monograma sıfırlandı." : "Logo reset.", "success");
            updateChrome();
            renderSettings(root);
          } catch (e) { showToast(e.message, true); }
        };
      }
      root.querySelectorAll(".prof-sel-btn").forEach((b) => {
        b.onclick = async () => {
          try {
            const res = await apiPost("/api/profiles/select", { company: b.dataset.comp });
            state.bootstrap = res.bootstrap;
            state.logoVersion += 1;
            state.lastLogoStats = null;
            updateChrome();
            renderSettings(root);
          } catch (e) { showToast(e.message, true); }
        };
      });
      root.querySelectorAll(".prof-del-btn").forEach((b) => {
        b.onclick = async () => {
          const pn = b.dataset.comp;
          if (!window.confirm(isTr ? `'${pn}' profilini silmek istiyor musunuz?` : `Delete profile '${pn}'?`)) return;
          try {
            const res = await apiPost("/api/profiles/delete", { company: pn });
            state.bootstrap = res.bootstrap;
            state.logoVersion += 1;
            showToast(isTr ? "Şirket / dükkan profili silindi." : "Profile deleted.", "success");
            updateChrome();
            renderSettings(root);
          } catch (e) { showToast(e.message, true); }
        };
      });
      $("stCreateProfBtn").onclick = async () => {
        const newName = ($("stNewProfileName").value || "").trim();
        if (!newName) { showToast(isTr ? "Yeni profil adı girin." : "Enter a profile name.", true); return; }
        try {
          const res = await apiPost("/api/profiles/create", { company: newName, display_name: newName });
          state.bootstrap = res.bootstrap;
          state.logoVersion += 1;
          state.lastLogoStats = null;
          showToast(isTr ? `'${newName}' profili oluşturuldu.` : `Created '${newName}'.`, "success");
          updateChrome();
          renderSettings(root);
        } catch (e) { showToast(e.message, true); }
      };
    } else if (tab === "mail") {
      root.querySelectorAll(".mail-preset-btn").forEach((btn) => {
        btn.onclick = () => {
          const picked = mailPresets.find((p) => p.id === btn.dataset.preset);
          if (!picked) return;
          let host = picked.smtp_host || "";
          let imap = picked.imap_host || "";
          if (picked.id === "roundcube") {
            const rawDom = (($("stMail").value || "").split("@")[1] || (prof.website || "").replace(/^https?:\/\/(www\.)?/i, "").split("/")[0] || "").trim().toLowerCase();
            if (rawDom) {
              host = `mail.${rawDom}`;
              imap = `mail.${rawDom}`;
              if ($("stWebmailUrl") && !$("stWebmailUrl").value) $("stWebmailUrl").value = `https://webmail.${rawDom}`;
            }
          }
          $("stSmtpHost").value = host;
          $("stSmtpPort").value = picked.smtp_port || 465;
          $("stImapHost").value = imap;
          showToast(`${picked.label}: ${picked.note || "Preset applied."}`, "info");
        };
      });
      $("stSaveMailBtn").onclick = async () => {
        try {
          const res = await apiPost("/api/profiles/save", {
            company: comp,
            smtp_email: $("stMail").value,
            smtp_username: $("stSmtpUser") ? $("stSmtpUser").value.trim() : "",
            smtp_password: $("stPass").value,
            smtp_host: $("stSmtpHost").value,
            smtp_port: Number($("stSmtpPort").value || 465),
            imap_host: $("stImapHost").value,
            webmail_url: $("stWebmailUrl") ? $("stWebmailUrl").value.trim() : "",
            default_mail_format: $("stMailFmt").value,
            signature_title: $("stSig").value,
            signature_text: $("stSigText").value,
          });
          state.bootstrap = res.bootstrap;
          showToast(isTr ? "E-posta ve imza ayarları kaydedildi." : "Mail settings saved.", "success");
          renderSettings(root);
        } catch (e) { showToast(e.message, true); }
      };
      $("stSmtpTestBtn").onclick = async () => {
        try {
          showToast(isTr ? "SMTP bağlantısı test ediliyor..." : "Testing SMTP connection...");
          const res = await apiPost("/api/mail/test-connection", {
            smtp_email: $("stMail").value,
            smtp_password: $("stPass").value,
            smtp_host: $("stSmtpHost").value,
            smtp_port: Number($("stSmtpPort").value || 465),
          });
          showToast(res.message || "SMTP connection passed.", "success");
        } catch (e) { showToast(e.message, true); }
      };
      $("stImapTestBtn").onclick = async () => {
        try {
          showToast(isTr ? "IMAP bağlantısı test ediliyor..." : "Testing IMAP connection...");
          const res = await apiPost("/api/imap/test", {
            email: $("stMail").value,
            password: $("stPass").value || undefined,
            host: $("stImapHost").value || undefined,
            port: 993,
          });
          showToast(res.message || "IMAP connection passed.", "success");
        } catch (e) { showToast(e.message, true); }
      };
    } else if (tab === "performance") {
      if (!pStats) loadPerfStats(false);
      $("stPerfRefreshBtn").onclick = () => loadPerfStats(false);
      const runOpt = async (vacuum, clearMaps) => {
        try {
          showToast(isTr ? "Bellek ve veritabanı optimize ediliyor..." : "Optimizing memory & database...");
          const res = await apiPost("/api/system/optimize", {
            vacuum,
            clear_caches: true,
            clear_maps: clearMaps,
          });
          state.lastOptimizeRes = res;
          state.lastPerfStats = res.stats;
          if (res.stats && res.stats.caches && res.stats.caches.maps) {
            state.bootstrap.cache_stats = res.stats.caches.maps;
          }
          showToast(isTr ? `Optimizasyon tamam (${res.elapsed_ms} ms).` : `Optimized (${res.elapsed_ms} ms).`, "success");
          renderSettings(root);
        } catch (e) { showToast(e.message, true); }
      };
      $("stOptQuickBtn").onclick = () => runOpt(false, false);
      $("stOptVacuumBtn").onclick = () => runOpt(true, false);
      $("stClearCacheBtn").onclick = () => runOpt(false, true);
      $("stSavePerfPrefsBtn").onclick = async () => {
        try {
          const res = await apiPost("/api/ui/prefs", {
            perf_prefs: {
              low_memory_mode: $("pfLowMem").checked,
              compact_tables: $("pfCompact").checked,
              disable_animations: $("pfNoAnim").checked,
              auto_optimize_on_start: $("pfAutoOpt").checked,
            },
          });
          state.bootstrap.ui_prefs = res.ui_prefs;
          applyPerfPrefs();
          showToast(isTr ? "Performans tercihleri uygulandı ve kaydedildi." : "Performance preferences saved.", "success");
          renderSettings(root);
        } catch (e) { showToast(e.message, true); }
      };
    } else if (tab === "ai") {
      if ($("stGoIntBtn")) $("stGoIntBtn").onclick = () => navigate("integrations");
      $("stSaveKeysBtn").onclick = async () => {
        const payload = {};
        root.querySelectorAll(".ak-model").forEach((el) => {
          const role = el.dataset.role;
          payload[role] = payload[role] || {};
          payload[role].model = el.value;
        });
        root.querySelectorAll(".ak-key").forEach((el) => {
          const role = el.dataset.role;
          payload[role] = payload[role] || {};
          if (el.value.trim()) payload[role].key = el.value.trim();
        });
        try {
          const res = await apiPost("/api/api-keys/save", { api_keys: payload });
          state.bootstrap.api_keys = res.api_keys;
          showToast(isTr ? "Yapay zeka modelleri ve anahtarlar kaydedildi." : "OpenRouter models and keys saved locally.", "success");
          renderSettings(root);
        } catch (e) { showToast(e.message, true); }
      };
      $("stTestKeyBtn").onclick = async () => {
        try {
          const res = await apiPost("/api/api-keys/test", { role: "seo" });
          showToast(res.message || "Key verified.");
        } catch (e) { showToast(e.message, true); }
      };
    } else if (tab === "team") {
      if ($("stProPlanBtn")) {
        $("stProPlanBtn").onclick = () => {
          $("proPlanFeedback").style.display = "none";
          $("proPlanDialog").showModal();
        };
      }
      if ($("stRegModeBtn")) {
        $("stRegModeBtn").onclick = async () => {
          const nextMode = auth.registration_mode === "admin_only" ? "open" : "admin_only";
          try {
            const res = await apiPost("/api/auth/registration-mode", { mode: nextMode });
            state.bootstrap.auth = res.auth;
            showToast(nextMode === "admin_only" ? (isTr ? "Kayıt modu: Sadece Yönetici ekleyebilir." : "Signup restricted to admins.") : (isTr ? "Kayıt modu: Açık kayıt." : "Open signup enabled."), "success");
            renderSettings(root);
          } catch (err) { showToast(err.message, true); }
        };
      }
      root.querySelectorAll(".op-role-btn").forEach((btn) => {
        btn.onclick = async () => {
          try {
            const res = await apiPost("/api/operators/role", { username: btn.dataset.user, role: btn.dataset.next });
            state.bootstrap.auth = res.auth;
            showToast(res.message || "Rol güncellendi.", "success");
            updateChrome();
            renderSettings(root);
          } catch (err) { showToast(err.message, true); }
        };
      });
      root.querySelectorAll(".op-reset-btn").forEach((btn) => {
        btn.onclick = () => {
          state.resetPwTarget = btn.dataset.user;
          $("resetPwTitle").textContent = isTr ? `Şifre Sıfırla: @${btn.dataset.user}` : `Reset Password: @${btn.dataset.user}`;
          $("resetPwInput").value = "";
          $("resetPwFeedback").style.display = "none";
          $("resetPwDialog").showModal();
        };
      });
      root.querySelectorAll(".op-del-btn").forEach((btn) => {
        btn.onclick = async () => {
          const u = btn.dataset.user;
          if (!window.confirm(isTr ? `@${u} hesabını kalıcı olarak silmek istiyor musunuz?` : `Delete operator @${u} permanently?`)) return;
          try {
            const res = await apiPost("/api/operators/delete", { username: u });
            state.bootstrap.auth = res.auth;
            showToast(res.message || "Kullanıcı silindi.", "success");
            updateChrome();
            renderSettings(root);
          } catch (err) { showToast(err.message, true); }
        };
      });
      root.querySelectorAll(".op-toggle-btn").forEach((btn) => {
        btn.onclick = async () => {
          try {
            const res = await apiPost("/api/operators/status", { username: btn.dataset.user, is_active: btn.dataset.next === "1" });
            state.bootstrap.auth = res.auth;
            showToast(res.message || "Updated.", "success");
            updateChrome();
            renderSettings(root);
          } catch (err) {
            showToast(err.message, true);
            if (err.message && err.message.toLowerCase().includes("seat")) $("proPlanDialog").showModal();
          }
        };
      });
      $("stManageOpsBtn").onclick = () => openAuthModal("login", false);
      if ($("stOpUserSel") && $("stOpSaveBtn")) {
        $("stOpUserSel").onchange = () => {
          const picked = (auth.users || []).find((u) => u.username === $("stOpUserSel").value);
          if (picked) {
            $("stOpPhone").value = picked.phone || "";
            $("stOpDept").value = picked.department || "General";
          }
        };
        $("stOpSaveBtn").onclick = async () => {
          try {
            const res = await apiPost("/api/team/operators/update", {
              username: $("stOpUserSel").value,
              phone: $("stOpPhone").value,
              department: $("stOpDept").value,
            });
            state.bootstrap.auth = res.auth;
            state.bootstrap.team = res.team;
            showToast(res.message || "Operator updated and groups synchronized.", "success");
            renderSettings(root);
          } catch (e) { showToast(e.message, true); }
        };
      }
      if ($("stEmailOnlyBtn")) {
        $("stEmailOnlyBtn").onclick = async () => {
          try {
            const res = await apiPost("/api/auth/email-mode", { enabled: !auth.email_only_auth });
            state.bootstrap.auth = res.auth;
            showToast(res.email_only_auth ? (isTr ? "Sadece yetkili e-posta ile giriş aktif." : "Authorized-email-only mode enabled.") : (isTr ? "Standart giriş + e-posta doğrulama aktif." : "Standard + email OTP mode enabled."), "success");
            renderSettings(root);
          } catch (e) { showToast(e.message, true); }
        };
      }
      if ($("stOpenWorktimeAdminBtn")) {
        $("stOpenWorktimeAdminBtn").onclick = () => openWorktimeDialog("admin");
      }
      if ($("alAddBtn")) {
        $("alAddBtn").onclick = async () => {
          const em = ($("alEmail").value || "").trim();
          if (!em) return;
          try {
            const res = await apiPost("/api/auth/allowlist/add", {
              email: em,
              display_name: ($("alName").value || "").trim(),
              department: ($("alDept").value || "General").trim(),
              role: $("alRole").value || "member",
            });
            state.bootstrap.auth = res.auth;
            showToast(res.message || "Email authorized.", "success");
            renderSettings(root);
          } catch (e) { showToast(e.message, true); }
        };
      }
      root.querySelectorAll(".al-send-btn").forEach((b) => {
        b.onclick = async () => {
          try {
            const res = await apiPost("/api/auth/email/request-code", { email: b.dataset.email });
            if (res.smtp_sent) showToast(isTr ? `Doğrulama kodu gönderildi: ${b.dataset.email}` : res.message, "success");
            else showToast(res.error || (isTr ? "Önce Ayarlar → E-posta / Roundcube SMTP bilgilerini kaydedin." : "Configure SMTP / Roundcube in Settings first."), true);
          } catch (e) { showToast(e.message, true); }
        };
      });
      root.querySelectorAll(".al-rev-btn").forEach((b) => {
        b.onclick = async () => {
          try {
            const res = await apiPost("/api/auth/allowlist/status", { email: b.dataset.email, status: b.dataset.next });
            state.bootstrap.auth = res.auth;
            showToast(res.message || "Status updated.", "info");
            renderSettings(root);
          } catch (e) { showToast(e.message, true); }
        };
      });
      root.querySelectorAll(".al-del-btn").forEach((b) => {
        b.onclick = async () => {
          try {
            const res = await apiPost("/api/auth/allowlist/delete", { email: b.dataset.email });
            state.bootstrap.auth = res.auth;
            showToast(isTr ? "Yetki silindi." : "Authorized email removed.", "info");
            renderSettings(root);
          } catch (e) { showToast(e.message, true); }
        };
      });
      $("stToggleLockBtn").onclick = async () => {
        try {
          const res = await apiPost("/api/auth/lock", { enabled: !auth.auth_required });
          state.bootstrap.auth = res.auth;
          showToast(res.auth.auth_required ? "Workspace login lock enabled." : "Workspace returned to local open mode.", "success");
          updateChrome();
          renderSettings(root);
        } catch (e) { showToast(e.message, true); }
      };
      if ($("stSignOutBtn")) {
        $("stSignOutBtn").onclick = async () => {
          const res = await apiPost("/api/auth/logout", {});
          state.bootstrap = res.bootstrap;
          showToast("Signed out.");
          updateChrome();
          renderView();
        };
      }
    } else if (tab === "database") {
      if ($("stReplayTourBtn")) $("stReplayTourBtn").onclick = () => startTour(0);
      if ($("stSnapNowBtn")) {
        $("stSnapNowBtn").onclick = async () => {
          try {
            const res = await apiPost("/api/db/backup-now", { keep: 7 });
            state.dbBackups = res.backups || [];
            showToast(res.message || (isTr ? "Doğrulanmış yedek oluşturuldu." : "Verified snapshot created."), "success");
            renderSettings(root);
          } catch (e) { showToast(e.message, true); }
        };
      }
    }
  }

  // ── Guided Onboarding Bubble Tour (Global & Per-Section), Language & Fullscreen ────
  function getTourSteps() {
    if (state.tourMode === "module" && window.FindixI18n && typeof window.FindixI18n.getModuleTour === "function") {
      const mSteps = window.FindixI18n.getModuleTour(state.tourView || state.view);
      if (Array.isArray(mSteps) && mSteps.length) return mSteps;
    }
    if (window.FindixI18n && typeof window.FindixI18n.getTourSteps === "function") {
      return window.FindixI18n.getTourSteps();
    }
    return [];
  }

  function _findTourTarget(selector) {
    if (!selector) return null;
    const parts = String(selector).split(",").map((s) => s.trim()).filter(Boolean);
    for (let i = 0; i < parts.length; i++) {
      try {
        const el = document.querySelector(parts[i]);
        if (el) {
          const r = el.getBoundingClientRect();
          if (r.width > 0 && r.height > 0) return el;
        }
      } catch (_e) { /* skip invalid selector */ }
    }
    return null;
  }

  function positionTourStep() {
    const steps = getTourSteps();
    const overlay = $("tourOverlay");
    if (!overlay || !state.tourActive || !steps.length) return;
    const step = steps[state.tourIndex] || steps[0];
    const sh = $("appShell");

    // Ensure target view & collapsed sidebar groups are visible ONLY in global tour
    if (state.tourMode !== "module") {
      if (step.target === "#dbCalendarCard" && state.view !== "dashboard") {
        navigate("dashboard");
        requestAnimationFrame(() => positionTourStep());
        return;
      }
      if (step.target === "#fxSubNavTabs" && !(VIEW_SUBTABS[state.view] || []).length) {
        navigate("dashboard");
        requestAnimationFrame(() => positionTourStep());
        return;
      }
      if (sh && (step.target.startsWith("[data-nav=") || step.target === "#companySwitch" || step.target === "#btnNavOpenMap")) {
        if (sh.classList.contains("nav-collapsed")) {
          sh.classList.remove("nav-collapsed");
          renderSidebar();
        }
        if (!state.navShowAll && /seo|compare|domain|competitors|chat|integrations|settings/.test(step.target)) {
          state.navShowAll = true;
          renderSidebar();
        }
      }
    }

    const target = _findTourTarget(step.target);
    const hl = $("tourHighlight");
    const pop = $("tourPopover");

    $("tourStepBadge").textContent = `${tr("tour_step_prefix", "Step")} ${state.tourIndex + 1} / ${steps.length}`;
    $("tourTitle").textContent = step.title;
    $("tourBody").textContent = step.body;

    const exBox = $("tourExample");
    const exLbl = $("tourExampleLbl");
    const exTxt = $("tourExampleText");
    if (exBox && exTxt) {
      if (step.example) {
        if (exLbl) exLbl.textContent = tr("tour_example_lbl", currentLang() === "tr" ? "Örnek Kullanım" : "Example");
        exTxt.textContent = step.example;
        exBox.hidden = false;
      } else {
        exBox.hidden = true;
      }
    }

    $("tourBackBtn").style.visibility = state.tourIndex === 0 ? "hidden" : "visible";
    $("tourNextBtn").textContent = state.tourIndex === steps.length - 1 ? tr("tour_done", "Finish") : tr("tour_next", "Next");
    $("tourDots").innerHTML = steps
      .map((_, i) => `<span class="tour-dot ${i === state.tourIndex ? "active" : ""}"></span>`)
      .join("");

    if (target) {
      target.scrollIntoView({ behavior: "auto", block: "center", inline: "nearest" });
      const rect = target.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const pad = 6;
        hl.style.display = "block";
        hl.style.top = `${Math.max(4, Math.round(rect.top - pad))}px`;
        hl.style.left = `${Math.max(4, Math.round(rect.left - pad))}px`;
        hl.style.width = `${Math.min(window.innerWidth - 8, Math.round(rect.width + pad * 2))}px`;
        hl.style.height = `${Math.min(window.innerHeight - 8, Math.round(rect.height + pad * 2))}px`;

        const popW = Math.min(372, window.innerWidth - 28);
        const popH = Math.max(200, pop.offsetHeight || 220);
        let top = rect.bottom + 14;
        let left = rect.left;
        const inSidebar = Boolean(target.closest && target.closest(".bx-sidebar"));
        if (inSidebar && rect.right + popW + 24 < window.innerWidth) {
          left = rect.right + 16;
          top = Math.max(16, Math.min(window.innerHeight - popH - 16, rect.top - 10));
        } else if (top + popH > window.innerHeight - 16) {
          top = Math.max(16, rect.top - popH - 14);
        }
        left = Math.max(14, Math.min(window.innerWidth - popW - 14, Math.round(left)));
        top = Math.max(14, Math.min(window.innerHeight - popH - 14, Math.round(top)));
        pop.style.top = `${top}px`;
        pop.style.left = `${left}px`;
        return;
      }
    }
    hl.style.display = "none";
    pop.style.top = "50%";
    pop.style.left = "calc(50% - 180px)";
  }

  function startTour(idx, modeView) {
    if (modeView && typeof modeView === "string") {
      state.tourMode = "module";
      state.tourView = modeView;
    } else {
      state.tourMode = "global";
      state.tourView = "dashboard";
      if (state.view !== "dashboard") navigate("dashboard");
    }
    const steps = getTourSteps();
    if (!steps.length) return;
    state.tourIndex = Math.max(0, Math.min(idx || 0, steps.length - 1));
    state.tourActive = true;
    $("tourOverlay").hidden = false;
    requestAnimationFrame(() => positionTourStep());
  }

  async function finishTour(markCompleted) {
    state.tourActive = false;
    if ($("tourOverlay")) $("tourOverlay").hidden = true;
    if (markCompleted) {
      try {
        localStorage.setItem("findix365_tour_done", "1");
      } catch (_err) { /* ignore */ }
      if (state.bootstrap && state.bootstrap.ui_prefs) {
        state.bootstrap.ui_prefs.tour_completed = true;
      }
      try {
        await apiPost("/api/ui/prefs", { tour_completed: true });
      } catch (_err) { /* ignore when locked/offline */ }
    }
  }

  async function switchLanguage(lang) {
    const next = window.FindixI18n ? window.FindixI18n.setLang(lang) : lang;
    if (state.bootstrap && state.bootstrap.ui_prefs) state.bootstrap.ui_prefs.lang = next;
    updateChrome();
    renderView();
    if (state.tourActive) positionTourStep();
    showToast(tr("lang_switched", next === "tr" ? "Dil Türkçe olarak değiştirildi." : "Language switched to English."));
    try {
      await apiPost("/api/ui/prefs", { lang: next });
    } catch (_err) { /* localStorage already updated */ }
  }

  function syncFullscreenState() {
    const shell = $("appShell");
    if (!shell) return;
    const domFs = Boolean(document.fullscreenElement);
    const f11Fs = Boolean(
      (window.matchMedia && window.matchMedia("(display-mode: fullscreen)").matches) ||
      (window.screen && Math.abs(window.innerHeight - window.screen.height) <= 6 && Math.abs(window.innerWidth - window.screen.width) <= 6)
    );
    const isFs = domFs || f11Fs;
    shell.classList.remove("fx-focus-fullscreen");
    shell.classList.toggle("is-fullscreen", isFs);
    const seam = $("btnSidebarSeam");
    if (seam) {
      const collapsed = shell.classList.contains("nav-collapsed");
      const isTr = currentLang() === "tr";
      const lbl = collapsed ? (isTr ? "Sol Menüyü Aç (Alt+S)" : "Expand Sidebar (Alt+S)") : (isTr ? "Sol Menüyü Daralt (Alt+S)" : "Collapse Sidebar (Alt+S)");
      seam.setAttribute("aria-label", lbl);
      seam.setAttribute("title", lbl);
      seam.setAttribute("aria-expanded", collapsed ? "false" : "true");
    }
  }

  function toggleSidebarCollapsed() {
    const shell = $("appShell");
    if (!shell) return;
    shell.classList.remove("fx-focus-fullscreen");
    const collapsed = shell.classList.toggle("nav-collapsed");
    try { localStorage.setItem("findix365_nav_collapsed", collapsed ? "1" : "0"); } catch (_e) { /* ignore */ }
    renderSidebar();
    syncFullscreenState();
  }

  async function toggleFullscreen() {
    const shell = $("appShell");
    if (shell) shell.classList.remove("fx-focus-fullscreen");
    if (document.fullscreenElement) {
      try {
        await document.exitFullscreen();
      } catch (_err) { /* fallback */ }
    } else if (document.documentElement.requestFullscreen) {
      try {
        await document.documentElement.requestFullscreen();
      } catch (_err) { /* fallback */ }
    }
    syncFullscreenState();
    applyStaticI18n();
  }

  // ── Bootstrap & Event Wiring ────────────────────────────────
  async function refreshBootstrap() {
    state.bootstrap = await apiGet("/api/bootstrap");
    const prefs = state.bootstrap.ui_prefs || {};
    let localLang = "";
    try {
      localLang = localStorage.getItem("findix365_lang") || localStorage.getItem("findix24_lang") || "";
    } catch (_err) { /* ignore */ }
    if (!localLang && prefs.lang && window.FindixI18n) {
      window.FindixI18n.setLang(prefs.lang);
    }
    updateChrome();
    renderView();
  }

  function tickClock() {
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, "0");
    const mm = String(now.getMinutes()).padStart(2, "0");
    $("fxClock").textContent = `${hh}:${mm}`;
  }

  function openAuthModal(mode, locked) {
    const isTr = currentLang() === "tr";
    const allowed = mode === "register" || mode === "otp" ? mode : "login";
    state.authMode = allowed;
    const isOtp = allowed === "otp";
    const isReg = allowed === "register";
    const auth = (state.bootstrap && state.bootstrap.auth) || {};
    const plan = auth.plan || { seats_used: 0, seat_limit: 5, tier: "free" };
    if ($("authTabOtp")) $("authTabOtp").classList.toggle("active", isOtp);
    $("authTabLogin").classList.toggle("active", !isReg && !isOtp);
    $("authTabRegister").classList.toggle("active", isReg);
    if ($("authOtpWrap")) $("authOtpWrap").style.display = isOtp ? "block" : "none";
    if ($("authFields")) $("authFields").style.display = isOtp ? "none" : "grid";
    $("auUsername").required = !isOtp;
    $("auPassword").required = !isOtp;
    $("auDispWrap").style.display = isReg ? "flex" : "none";
    $("auMailWrap").style.display = isReg ? "flex" : "none";
    if ($("auPhoneWrap")) $("auPhoneWrap").style.display = isReg ? "flex" : "none";
    if ($("auDeptWrap")) $("auDeptWrap").style.display = isReg ? "flex" : "none";
    if ($("auRoleWrap")) $("auRoleWrap").style.display = isReg ? "flex" : "none";
    if ($("authSeatBanner")) {
      $("authSeatBanner").style.display = isReg ? "flex" : "none";
      $("authSeatBanner").innerHTML = `<span>${isTr ? "Koltuk Durumu:" : "Seats:"} <strong>${plan.seats_used || 0} / ${plan.seat_limit || 5}</strong></span><span>${plan.tier === "pro" ? "Pro" : (isTr ? "Ücretsiz (Maks 5)" : "Free (Max 5)")}</span>`;
    }
    $("authSubmitBtn").textContent = isOtp
      ? (isTr ? "Doğrula & Giriş Yap" : "Verify & Sign In")
      : (isReg ? (isTr ? "Kullanıcı Oluştur" : "Create Operator") : (isTr ? "Giriş Yap" : "Sign In"));
    $("btnCloseAuth").style.display = locked ? "none" : "inline-flex";
    $("authErrorMsg").style.display = "none";
    if ($("auOtpStatus")) $("auOtpStatus").style.display = "none";
    if (!$("authDialog").open) {
      $("authDialog").showModal();
    }
    if (isOtp && $("auOtpEmail")) $("auOtpEmail").focus();
    else $("auUsername").focus();
  }

  function wireGlobalEvents() {
    try {
      if (localStorage.getItem("findix365_nav_collapsed") === "1") {
        $("appShell").classList.add("nav-collapsed");
      }
    } catch (_e) { /* ignore */ }
    const cb = $("btnCollapseNav");
    if (cb) {
      cb.onclick = toggleSidebarCollapsed;
    }
    const seamBtn = $("btnSidebarSeam");
    if (seamBtn) {
      seamBtn.onclick = toggleSidebarCollapsed;
    }
    syncFullscreenState();
    window.addEventListener("resize", syncFullscreenState);
    $("btnWordmarkHome").onclick = () => navigate("dashboard");
    $("btnOpenHub").onclick = () => navigate("hub");
    $("btnOperator").onclick = () => openAuthModal("login", false);
    $("btnOpenSettings").onclick = () => navigate("settings");
    $("btnNavOpenMap").onclick = () => navigate("map");
    if ($("btnLangTr")) $("btnLangTr").onclick = () => switchLanguage("tr");
    if ($("btnLangEn")) $("btnLangEn").onclick = () => switchLanguage("en");
    if ($("btnStartTour")) $("btnStartTour").onclick = () => startTour(0);
    if ($("btnFullscreen")) $("btnFullscreen").onclick = toggleFullscreen;
    if ($("btnToggleModuleGuide")) {
      $("btnToggleModuleGuide").onclick = () => {
        state.guideOpen = !state.guideOpen;
        updateModuleGuideBar();
      };
    }
    const tipEl = $("fxHelpTooltip");
    if (tipEl) {
      const hideTip = () => { tipEl.hidden = true; };
      const showTip = (target) => {
        const el = target && target.closest ? target.closest("[data-tip]") : null;
        if (!el) return;
        if (el.tagName === "SELECT" || el.querySelector("select")) {
          if (document.activeElement && (document.activeElement.tagName === "SELECT" || el.contains(document.activeElement))) {
            hideTip();
            return;
          }
          if (target && target.tagName === "SELECT") {
            hideTip();
            return;
          }
        }
        const txt = el.getAttribute("data-tip") || "";
        if (!txt) return;
        const isRail = $("appShell") && $("appShell").classList.contains("nav-collapsed") && el.closest(".bx-sidebar");
        if (!isRail && el.classList && el.classList.contains("bx-nav-item")) return;
        tipEl.textContent = txt;
        tipEl.hidden = false;
        const rect = el.getBoundingClientRect();
        const tipW = Math.min(300, tipEl.offsetWidth || 260);
        if (isRail) {
          tipEl.style.top = `${Math.max(8, Math.round(rect.top + rect.height / 2 - (tipEl.offsetHeight || 30) / 2))}px`;
          tipEl.style.left = `${Math.round(rect.right + 10)}px`;
        } else {
          const top = rect.bottom + 8 + 70 > window.innerHeight ? Math.max(8, rect.top - (tipEl.offsetHeight || 42) - 8) : rect.bottom + 8;
          const left = Math.max(10, Math.min(window.innerWidth - tipW - 10, rect.left + rect.width / 2 - tipW / 2));
          tipEl.style.top = `${top}px`;
          tipEl.style.left = `${left}px`;
        }
      };
      document.addEventListener("mouseover", (ev) => showTip(ev.target));
      document.addEventListener("mouseout", (ev) => { if (ev.target && ev.target.closest && ev.target.closest("[data-tip]")) hideTip(); });
      document.addEventListener("pointerdown", hideTip, true);
      document.addEventListener("mousedown", hideTip, true);
      document.addEventListener("change", hideTip, true);
      document.addEventListener("keydown", hideTip, true);
      document.addEventListener("focusin", (ev) => {
        if (ev.target && ev.target.tagName === "SELECT") { hideTip(); return; }
        showTip(ev.target);
      });
      document.addEventListener("focusout", hideTip);
      document.addEventListener("scroll", hideTip, true);
      document.addEventListener("touchstart", (ev) => {
        if (ev.target && ev.target.closest && ev.target.closest("[data-tip]")) showTip(ev.target);
        else hideTip();
      }, { passive: true });
    }
    if ($("tourBackBtn")) {
      $("tourBackBtn").onclick = () => {
        state.tourIndex = Math.max(0, state.tourIndex - 1);
        positionTourStep();
      };
    }
    if ($("tourNextBtn")) {
      $("tourNextBtn").onclick = () => {
        const steps = getTourSteps();
        if (state.tourIndex >= steps.length - 1) finishTour(true);
        else {
          state.tourIndex += 1;
          positionTourStep();
        }
      };
    }
    if ($("tourSkipBtn")) $("tourSkipBtn").onclick = () => finishTour(true);
    document.addEventListener("fullscreenchange", () => {
      syncFullscreenState();
      applyStaticI18n();
    });
    document.addEventListener("keydown", (ev) => {
      if (ev.altKey && (ev.key === "s" || ev.key === "S")) {
        ev.preventDefault();
        toggleSidebarCollapsed();
        return;
      }
      if (ev.key === "F11") {
        setTimeout(syncFullscreenState, 120);
      }
      if (ev.key === "Escape") {
        if (state.tourActive) finishTour(true);
        else if ($("crmDrawer") && !$("crmDrawer").hidden) closeDrawer();
      }
    });
    if ($("btnCloseInt")) $("btnCloseInt").onclick = () => $("integrationDialog").close();
    if ($("btnTestInt")) {
      $("btnTestInt").onclick = async () => {
        if (!state.activeIntegration) return;
        const btn = $("btnTestInt");
        const fb = $("intDialogFeedback");
        btn.disabled = true;
        fb.style.display = "block";
        fb.style.color = "var(--fx-text-2)";
        fb.textContent = currentLang() === "tr" ? "Canlı bağlantı test ediliyor..." : "Testing live connection...";
        try {
          const res = await apiPost("/api/integrations/test", { id: state.activeIntegration.id, fields: collectIntegrationFields() });
          fb.textContent = res.message || "OK";
          fb.style.color = state.theme === "dark" ? "#8fa6ff" : "#3f56c9";
          showToast(res.message || "OK", "success");
        } catch (err) {
          fb.textContent = err.message;
          fb.style.color = "#e28095";
          showToast(err.message, true);
        } finally {
          btn.disabled = false;
        }
      };
    }
    if ($("intForm")) {
      $("intForm").onsubmit = async (ev) => {
        ev.preventDefault();
        if (!state.activeIntegration) return;
        try {
          const res = await apiPost("/api/integrations/save", { id: state.activeIntegration.id, fields: collectIntegrationFields() });
          if (res.bootstrap) state.bootstrap = res.bootstrap;
          else state.bootstrap.integration_statuses = res.integration_statuses;
          $("integrationDialog").close();
          showToast(currentLang() === "tr" ? "API ayarları yerel olarak kaydedildi." : "Credentials saved locally.", "success");
          if (state.view === "integrations") renderView();
        } catch (err) {
          const fb = $("intDialogFeedback");
          fb.style.display = "block";
          fb.style.color = "var(--bx-danger)";
          fb.textContent = err.message;
        }
      };
    }
    if ($("btnCloseProPlan")) $("btnCloseProPlan").onclick = () => $("proPlanDialog").close();
    if ($("proPlanForm")) {
      $("proPlanForm").onsubmit = async (ev) => {
        ev.preventDefault();
        const fb = $("proPlanFeedback");
        try {
          const res = await apiPost("/api/plan/activate", { license_key: $("proLicenseInput").value });
          state.bootstrap.auth = res.auth;
          $("proPlanDialog").close();
          showToast(res.message || "Pro plan activated!", "success");
          updateChrome();
          renderView();
        } catch (err) {
          fb.style.display = "block";
          fb.style.color = "var(--bx-danger)";
          fb.textContent = err.message;
        }
      };
    }
    window.addEventListener("message", async (ev) => {
      if (ev.origin !== window.location.origin) return;
      const d = ev.data;
      if (d && (d.type === "findix365_compare" || d.type === "findix24_compare") && d.a && d.b) {
        state.cmpPrefillA = d.a.website || "";
        state.cmpPrefillB = d.b.website || "";
        navigate("compare");
        try {
          showToast(currentLang() === "tr" ? `${d.a.name} vs ${d.b.name} kıyaslanıyor...` : `Comparing ${d.a.name} vs ${d.b.name}...`);
          const res = await apiPost("/api/compare/companies", { url_a: state.cmpPrefillA, url_b: state.cmpPrefillB });
          state.lastCompareData = res.data;
          if (state.view === "compare") renderCompare($("viewRoot"));
        } catch (err) {
          showToast(err.message, true);
        }
      }
    });
    window.addEventListener("resize", () => {
      if (state.tourActive) positionTourStep();
    });
    $("btnCloseDrawer").onclick = closeDrawer;
    $("drawerBackdrop").onclick = closeDrawer;

    if ($("btnCloseResetPw")) $("btnCloseResetPw").onclick = () => $("resetPwDialog").close();
    if ($("resetPwForm")) {
      $("resetPwForm").onsubmit = async (ev) => {
        ev.preventDefault();
        const fb = $("resetPwFeedback");
        try {
          const res = await apiPost("/api/operators/reset-password", { username: state.resetPwTarget, new_password: $("resetPwInput").value });
          $("resetPwDialog").close();
          showToast(res.message || "Şifre sıfırlandı.", "success");
        } catch (err) {
          fb.style.display = "block";
          fb.style.color = "var(--bx-danger)";
          fb.textContent = err.message;
        }
      };
    }
    if ($("authTabOtp")) $("authTabOtp").onclick = () => openAuthModal("otp", $("btnCloseAuth").style.display === "none");
    $("authTabLogin").onclick = () => openAuthModal("login", $("btnCloseAuth").style.display === "none");
    $("authTabRegister").onclick = () => openAuthModal("register", $("btnCloseAuth").style.display === "none");
    $("btnCloseAuth").onclick = () => $("authDialog").close();
    if ($("btnOtpSendCode")) {
      $("btnOtpSendCode").onclick = async () => {
        const em = ($("auOtpEmail").value || "").trim();
        const stEl = $("auOtpStatus");
        if (!em) return;
        $("authErrorMsg").style.display = "none";
        if (stEl) { stEl.style.display = "block"; stEl.textContent = currentLang() === "tr" ? "Doğrulama kodu gönderiliyor..." : "Sending verification code..."; }
        try {
          const res = await apiPost("/api/auth/email/request-code", { email: em });
          if (res.smtp_sent) {
            if (stEl) stEl.textContent = currentLang() === "tr" ? `6 haneli kod ${em} adresine gönderildi (10 dk geçerli).` : `6-digit code sent to ${em} (valid for 10 min).`;
            if ($("auOtpCode")) $("auOtpCode").focus();
          } else {
            if (stEl) stEl.style.display = "none";
            $("authErrorMsg").textContent = res.error || "SMTP / Roundcube not configured.";
            $("authErrorMsg").style.display = "block";
          }
        } catch (err) {
          if (stEl) stEl.style.display = "none";
          $("authErrorMsg").textContent = err.message;
          $("authErrorMsg").style.display = "block";
        }
      };
    }
    $("authForm").onsubmit = async (ev) => {
      ev.preventDefault();
      $("authErrorMsg").style.display = "none";
      if (state.authMode === "otp") {
        try {
          const res = await apiPost("/api/auth/email/verify-code", {
            email: $("auOtpEmail").value,
            code: $("auOtpCode").value,
            password: $("auOtpNewPass") ? $("auOtpNewPass").value : "",
          });
          state.bootstrap = res.bootstrap;
          $("authForm").reset();
          $("authDialog").close();
          showToast(res.message || `Verified as ${res.user.username}.`, "success");
          updateChrome();
          renderView();
        } catch (err) {
          $("authErrorMsg").textContent = err.message;
          $("authErrorMsg").style.display = "block";
        }
        return;
      }
      const isReg = state.authMode === "register";
      const endpoint = isReg ? "/api/auth/register" : "/api/auth/login";
      try {
        const res = await apiPost(endpoint, {
          username: $("auUsername").value,
          password: $("auPassword").value,
          display_name: $("auDisplay").value,
          email: $("auEmail").value,
          phone: $("auPhone") ? $("auPhone").value : "",
          department: $("auDepartment") ? $("auDepartment").value : "General",
          role: $("auRole") ? $("auRole").value : "member",
        });
        state.bootstrap = res.bootstrap;
        $("authForm").reset();
        $("authDialog").close();
        showToast(res.message || `Signed in as ${res.user.username}.`, "success");
        updateChrome();
        renderView();
      } catch (err) {
        $("authErrorMsg").textContent = err.message;
        $("authErrorMsg").style.display = "block";
      }
    };

    $("sbBtnRefresh").onclick = () => refreshBootstrap().then(() => showToast("Workspace synced."));
    $("sbBtnQueue").onclick = () => navigate("queue");
    $("sbBtnCompare").onclick = () => navigate("compare");
    $("sbBtnMap").onclick = () => navigate("map");

    $("globalSearch").oninput = () => {
      if (state.searchTimer) clearTimeout(state.searchTimer);
      const qVal = ($("globalSearch").value || "").trim();
      state.searchTimer = setTimeout(async () => {
        if (!qVal) {
          state.ftsMatchNames = null;
        } else {
          try {
            const res = await apiGet(`/api/leads/search?q=${encodeURIComponent(qVal)}`);
            state.ftsMatchNames = new Set((res.leads || []).map((l) => l.business_name));
          } catch (_e) {
            state.ftsMatchNames = null;
          }
        }
        if (state.view === "dashboard" || state.view === "crm") renderView();
      }, 140);
    };

    $("companySwitch").onchange = async (e) => {
      try {
        const res = await apiPost("/api/profiles/select", { company: e.target.value });
        state.bootstrap = res.bootstrap;
        state.selectedLeads = new Set();
        state.crmGroupFilter = "All";
        closeDrawer();
        showToast(currentLang() === "tr" ? `Aktif şirket: ${e.target.value}` : `Switched active company to ${e.target.value}.`);
        updateChrome();
        renderView();
      } catch (err) {
        showToast(err.message, true);
      }
    };

    $("btnQuickNewLead").onclick = () => {
      $("newLeadForm").reset();
      $("newLeadDialog").showModal();
    };
    $("btnCancelNewLead").onclick = () => $("newLeadDialog").close();
    $("newLeadForm").onsubmit = async (ev) => {
      ev.preventDefault();
      try {
        const res = await apiPost("/api/leads", {
          business_name: $("nlName").value,
          stage: $("nlStage").value,
          email: $("nlMail").value,
          phone: $("nlPhone").value,
          website: $("nlWeb").value,
          address: $("nlAddress").value,
          estimated_value: Number($("nlValue").value || 0),
          tags: $("nlTags").value,
          notes: $("nlNote").value,
        });
        state.bootstrap.leads = res.leads;
        $("newLeadDialog").close();
        showToast("Lead added to CRM.", "success");
        updateChrome();
        renderView();
      } catch (err) {
        showToast(err.message, true);
      }
    };
    document.addEventListener("keydown", (ev) => {
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "k") {
        const s = $("globalSearch");
        if (s) {
          ev.preventDefault();
          s.focus();
          s.select();
        }
      } else if (ev.key === "Escape") {
        const menu = $("dashExportMenu");
        if (menu) menu.hidden = true;
      }
    });
    document.addEventListener("click", (ev) => {
      const menu = $("dashExportMenu");
      if (menu && !menu.hidden && !ev.target.closest(".db-export-wrap")) {
        menu.hidden = true;
      }
      const nPop = $("notifPopover");
      if (nPop && !nPop.hidden && !ev.target.closest(".fx-notif-wrap")) {
        nPop.hidden = true;
        const nBtn = $("btnNotifBell");
        if (nBtn) nBtn.setAttribute("aria-expanded", "false");
      }
    });
    if ($("btnThemeLight")) $("btnThemeLight").onclick = () => applyTheme("light");
    if ($("btnThemeDark")) $("btnThemeDark").onclick = () => applyTheme("dark");
    if ($("fxWorkStatusBtn")) {
      $("fxWorkStatusBtn").onclick = () => openWorktimeDialog("me");
    }
    if ($("btnCloseWorktime")) {
      $("btnCloseWorktime").onclick = () => {
        const d = $("worktimeDialog");
        if (d && d.open) d.close();
        clearInterval(state.worktimeTickTimer);
      };
    }
    refreshWorktimeState();
    wireCalFlowEvents();
    if ($("btnNotifBell")) {
      $("btnNotifBell").onclick = (ev) => {
        ev.stopPropagation();
        const pop = $("notifPopover");
        if (!pop) return;
        const nextOpen = pop.hidden;
        pop.hidden = !nextOpen;
        $("btnNotifBell").setAttribute("aria-expanded", String(nextOpen));
      };
    }
  }

  /* ── Visual Calendar Workflow & Arrow Dependency Planner ── */
  const CF_NODE_W = 240;
  const CF_NODE_H = 108;

  function cfFilteredTasks() {
    const all = (state.bootstrap && state.bootstrap.tasks) || [];
    const dayKey = state.calSelectedDay || new Date().toISOString().slice(0, 10);
    const monthPrefix = `${state.calYear}-${String(state.calMonth + 1).padStart(2, "0")}-`;
    return all.filter((t) => {
      const dd = String(t.due_date || "").slice(0, 10);
      if (state.cfScope === "day" && dd !== dayKey) return false;
      if (state.cfScope === "month" && !dd.startsWith(monthPrefix)) return false;
      if (state.cfGroupFilter !== "All" && (t.group_name || "") !== state.cfGroupFilter) return false;
      return true;
    });
  }

  function cfPopulateSelects() {
    const bs = state.bootstrap || {};
    const channels = ((bs.team && bs.team.channels) || []).filter((c) => c && c.name);
    const operators = ((bs.team && bs.team.operators) || []);
    const leads = bs.leads || [];
    const gFilter = $("cfGroupFilter");
    if (gFilter) {
      const names = Array.from(new Set(channels.map((c) => c.name)));
      gFilter.innerHTML = `<option value="All">${esc(tr("cf_all_groups", "All Groups"))}</option>` +
        names.map((n) => `<option value="${esc(n)}" ${state.cfGroupFilter === n ? "selected" : ""}>#${esc(n)}</option>`).join("");
    }
    const gSel = $("cfTaskGroup");
    if (gSel) {
      const names = Array.from(new Set(channels.map((c) => c.name)));
      gSel.innerHTML = `<option value="">${esc(tr("cf_no_group", "No Group"))}</option>` +
        names.map((n) => `<option value="${esc(n)}">#${esc(n)}</option>`).join("");
    }
    const aList = $("cfAssigneeList");
    if (aList) {
      aList.innerHTML = operators.map((o) => `<option value="${esc(o.username)}">${esc(o.display_name || o.username)}</option>`).join("");
    }
    const lSel = $("cfTaskLead");
    if (lSel) {
      lSel.innerHTML = `<option value="">${esc(tr("cf_no_lead", "No Linked Lead"))}</option>` +
        leads.slice(0, 120).map((l) => `<option value="${esc(l.business_name)}">${esc(l.business_name)}</option>`).join("");
    }
    const dInp = $("cfTaskDate");
    if (dInp && !dInp.value) dInp.value = state.calSelectedDay || new Date().toISOString().slice(0, 10);
  }

  function cfComputeAutoPositions(tasks, links) {
    const ids = new Set(tasks.map((t) => Number(t.id)));
    const preds = new Map();
    const succs = new Map();
    tasks.forEach((t) => { preds.set(Number(t.id), []); succs.set(Number(t.id), []); });
    links.forEach((ln) => {
      const a = Number(ln.from_task_id), b = Number(ln.to_task_id);
      if (ids.has(a) && ids.has(b)) {
        succs.get(a).push(b);
        preds.get(b).push(a);
      }
    });
    const depth = new Map();
    const visiting = new Set();
    const getDepth = (id) => {
      if (depth.has(id)) return depth.get(id);
      if (visiting.has(id)) return 0;
      visiting.add(id);
      const ps = preds.get(id) || [];
      const d = ps.length ? Math.max(...ps.map(getDepth)) + 1 : 0;
      visiting.delete(id);
      depth.set(id, d);
      return d;
    };
    const sorted = [...tasks].sort((a, b) => String(a.due_date || "").localeCompare(String(b.due_date || "")) || (Number(a.id) - Number(b.id)));
    const cols = new Map();
    sorted.forEach((t) => {
      const col = getDepth(Number(t.id));
      if (!cols.has(col)) cols.set(col, []);
      cols.get(col).push(t);
    });
    const pos = new Map();
    Array.from(cols.keys()).sort((a, b) => a - b).forEach((col) => {
      cols.get(col).forEach((t, rowIdx) => {
        pos.set(Number(t.id), { x: 44 + col * 300, y: 44 + rowIdx * 144 });
      });
    });
    return pos;
  }

  function cfLinkTypeLabel(kind) {
    if (kind === "blocks") return tr("cf_link_blocks", "Blocks");
    if (kind === "handoff") return tr("cf_link_handoff", "Handoff");
    if (kind === "related") return tr("cf_link_related", "Related");
    return tr("cf_link_next", "Next Step");
  }

  function cfDrawEdges(tasks, links, posMap, previewTo) {
    const svg = $("cfEdgesSvg");
    if (!svg) return;
    const isDark = state.theme === "dark";
    const strokeMain = isDark ? "#5b7cfa" : "#3f56c9";
    const strokeBlock = isDark ? "#dfa2b0" : "#8c5263";
    const strokeRel = isDark ? "#7e8ea3" : "#64748b";

    const idSet = new Set(tasks.map((t) => Number(t.id)));
    const activeLinks = links.filter((l) => idSet.has(Number(l.from_task_id)) && idSet.has(Number(l.to_task_id)));

    const defs = `
      <defs>
        <marker id="cfArrowMain" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0,1 L9,5 L0,9 z" fill="${strokeMain}"></path>
        </marker>
        <marker id="cfArrowBlock" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0,1 L9,5 L0,9 z" fill="${strokeBlock}"></path>
        </marker>
        <marker id="cfArrowRel" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0,1 L9,5 L0,9 z" fill="${strokeRel}"></path>
        </marker>
      </defs>`;

    const edgeMarkup = activeLinks.map((ln) => {
      const p1 = posMap.get(Number(ln.from_task_id));
      const p2 = posMap.get(Number(ln.to_task_id));
      if (!p1 || !p2) return "";
      const x1 = p1.x + CF_NODE_W;
      const y1 = p1.y + CF_NODE_H / 2;
      const x2 = p2.x;
      const y2 = p2.y + CF_NODE_H / 2;
      const dx = Math.max(58, Math.abs(x2 - x1) * 0.45);
      const d = x2 >= x1 - 12
        ? `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`
        : `M ${x1} ${y1} C ${x1 + 70} ${y1 - 80}, ${x2 - 70} ${y2 - 80}, ${x2} ${y2}`;
      const mx = (x1 + x2) / 2;
      const my = x2 >= x1 - 12 ? (y1 + y2) / 2 - 6 : Math.min(y1, y2) - 56;
      const color = ln.link_type === "blocks" ? strokeBlock : (ln.link_type === "related" ? strokeRel : strokeMain);
      const marker = ln.link_type === "blocks" ? "url(#cfArrowBlock)" : (ln.link_type === "related" ? "url(#cfArrowRel)" : "url(#cfArrowMain)");
      const lbl = ln.label || cfLinkTypeLabel(ln.link_type);
      const dash = ln.link_type === "related" ? 'stroke-dasharray="5 4"' : "";
      return `
        <g class="cf-edge-group" data-link-id="${Number(ln.id)}">
          <path d="${d}" fill="none" stroke="transparent" stroke-width="14" class="cf-edge-hit"></path>
          <path d="${d}" fill="none" stroke="${color}" stroke-width="2" ${dash} marker-end="${marker}" class="cf-edge-line"></path>
          <g transform="translate(${mx},${my})" class="cf-edge-lbl-g">
            <rect x="-36" y="-10" width="72" height="18" rx="5" class="cf-edge-lbl-bg"></rect>
            <text x="0" y="3" text-anchor="middle" class="cf-edge-lbl-txt">${esc(lbl.slice(0, 12))}</text>
          </g>
        </g>`;
    }).join("");

    let previewMarkup = "";
    if (previewTo && state.cfLinkFromId != null) {
      const p1 = posMap.get(Number(state.cfLinkFromId));
      if (p1) {
        const x1 = p1.x + CF_NODE_W;
        const y1 = p1.y + CF_NODE_H / 2;
        const dx = Math.max(40, Math.abs(previewTo.x - x1) * 0.4);
        const pd = `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${previewTo.x - dx} ${previewTo.y}, ${previewTo.x} ${previewTo.y}`;
        previewMarkup = `<path d="${pd}" fill="none" stroke="${strokeMain}" stroke-width="2" stroke-dasharray="6 4" marker-end="url(#cfArrowMain)" pointer-events="none"></path>`;
      }
    }

    svg.innerHTML = defs + edgeMarkup + previewMarkup;
    svg.querySelectorAll("[data-link-id]").forEach((g) => {
      g.onclick = async (ev) => {
        ev.stopPropagation();
        const lid = Number(g.dataset.linkId);
        try {
          const res = await apiPost("/api/tasks/links/delete", { id: lid });
          state.bootstrap.task_links = res.task_links || [];
          showToast(tr("cf_toast_unlinked", "Arrow connection removed."), "info");
          renderCalFlow();
        } catch (err) {
          showToast(err.message, true);
        }
      };
    });
  }

  function renderCalFlow() {
    const dlg = $("calFlowDialog");
    if (!dlg || !dlg.open) return;
    cfPopulateSelects();
    const isTr = currentLang() === "tr";
    const tasks = cfFilteredTasks();
    const links = (state.bootstrap && state.bootstrap.task_links) || [];
    const autoPos = cfComputeAutoPositions(tasks, links);
    const posMap = new Map();
    let maxX = 960, maxY = 500;
    tasks.forEach((t) => {
      const id = Number(t.id);
      const hasPos = t.pos_x != null && t.pos_y != null && !Number.isNaN(Number(t.pos_x)) && !Number.isNaN(Number(t.pos_y));
      const p = hasPos ? { x: Number(t.pos_x), y: Number(t.pos_y) } : (autoPos.get(id) || { x: 44, y: 44 });
      posMap.set(id, p);
      maxX = Math.max(maxX, p.x + CF_NODE_W + 120);
      maxY = Math.max(maxY, p.y + CF_NODE_H + 120);
    });

    const stage = $("cfCanvasStage");
    const svg = $("cfEdgesSvg");
    const nodesLayer = $("cfNodesLayer");
    const emptyHint = $("cfEmptyHint");
    if (stage) { stage.style.width = `${maxX}px`; stage.style.height = `${maxY}px`; }
    if (svg) { svg.setAttribute("width", String(maxX)); svg.setAttribute("height", String(maxY)); svg.setAttribute("viewBox", `0 0 ${maxX} ${maxY}`); }

    const linkBtn = $("btnCfLinkMode");
    if (linkBtn) {
      linkBtn.classList.toggle("active", state.cfLinkMode);
      linkBtn.textContent = state.cfLinkMode ? tr("cf_btn_link_active", "Linking Active...") : tr("cf_btn_link", "Connect Arrows");
    }
    const banner = $("cfLinkBanner");
    if (banner) {
      if (state.cfLinkMode || state.cfLinkFromId != null) {
        const srcTask = tasks.find((t) => Number(t.id) === Number(state.cfLinkFromId));
        banner.hidden = false;
        banner.textContent = srcTask
          ? `${tr("cf_link_pick_target", "Now click a target card to draw the arrow from:")} "${srcTask.title}"`
          : tr("cf_link_prompt", "Select a source node's right handle (or click any node) to start an arrow.");
      } else {
        banner.hidden = true;
      }
    }

    const sub = $("cfSubtitle");
    if (sub) {
      sub.textContent = state.cfScope === "day"
        ? `${state.calSelectedDay || new Date().toISOString().slice(0, 10)}`
        : (state.cfScope === "month" ? `${state.calYear}-${String(state.calMonth + 1).padStart(2, "0")}` : (isTr ? "Tüm Planlı Adımlar" : "All Planned Steps"));
    }

    if (emptyHint) {
      emptyHint.hidden = tasks.length > 0;
      emptyHint.textContent = tr("cf_empty", "No planned steps in this scope yet. Click '+ Add Step' to place your first card and connect arrows.");
    }

    const groupSet = new Set(tasks.map((t) => t.group_name).filter(Boolean));
    const visibleIds = new Set(tasks.map((t) => Number(t.id)));
    const visibleLinkCount = links.filter((l) => visibleIds.has(Number(l.from_task_id)) && visibleIds.has(Number(l.to_task_id))).length;
    if ($("cfStatsLbl")) {
      $("cfStatsLbl").textContent = `${tasks.length} ${isTr ? "adım" : "steps"} · ${visibleLinkCount} ${isTr ? "ok bağlantısı" : "links"} · ${groupSet.size} ${isTr ? "grup" : "groups"}`;
    }

    dlg.querySelectorAll("[data-cfscope]").forEach((b) => b.classList.toggle("active", b.dataset.cfscope === state.cfScope));

    if (nodesLayer) {
      nodesLayer.innerHTML = tasks.map((t) => {
        const id = Number(t.id);
        const p = posMap.get(id);
        const isDone = t.status === "Completed";
        const isSrc = Number(state.cfLinkFromId) === id;
        const prioCls = t.priority === "High" ? "p-high" : (t.priority === "Low" ? "p-low" : "p-norm");
        const person = t.owner_user ? `@${t.owner_user}` : "";
        const tTime = t.start_time ? (t.end_time ? `${t.start_time}–${t.end_time}` : t.start_time) : "";
        const rem = Number(t.reminder_minutes || 0);
        const recMap = isTr ? { daily: "Günlük", weekly: "Haftalık", monthly: "Aylık" } : { daily: "Daily", weekly: "Weekly", monthly: "Monthly" };
        const rec = (t.recurrence && t.recurrence !== "none") ? (recMap[t.recurrence] || t.recurrence) : "";
        const tTypeMap = isTr ? { task: "Görev", call: "Arama", meeting: "Toplantı", email: "E-posta", visit: "Saha", whatsapp: "WA" } : { task: "Task", call: "Call", meeting: "Meet", email: "Mail", visit: "Visit", whatsapp: "WA" };
        const tTypeLbl = tTypeMap[t.activity_type || "task"] || tTypeMap.task;
        return `
          <div class="cf-node ${isDone ? "is-done" : ""} ${isSrc ? "is-link-src" : ""}" data-node-id="${id}" style="left:${p.x}px;top:${p.y}px;width:${CF_NODE_W}px;min-height:${CF_NODE_H}px">
            <button type="button" class="cf-port cf-port-in" data-port-in="${id}" title="${isTr ? "Hedef bağlantı noktası" : "Target link port"}"></button>
            <div class="cf-node-head">
              <button type="button" class="cf-check ${isDone ? "checked" : ""}" data-cf-toggle="${id}" title="${isTr ? "Durumu değiştir" : "Toggle status"}">${isDone ? "&#10003;" : ""}</button>
              <span class="cf-prio-dot ${prioCls}" title="${esc(prioLabel(t.priority || "Normal"))}"></span>
              <span class="cf-node-date" style="white-space:nowrap">${esc((t.due_date || "").slice(0, 10) || "-")}</span>
              <button type="button" class="cf-node-wa" data-cf-wa="${id}" title="${isTr ? "WhatsApp grubuna gönder" : "Send to WhatsApp group"}">WA</button>
              <button type="button" class="cf-node-del" data-cf-del="${id}" title="${isTr ? "Adımı sil" : "Delete step"}">&times;</button>
            </div>
            <div class="cf-node-title">${esc(t.title)}</div>
            <div class="cf-node-meta">
              ${tTime ? `<span class="cal-mini-pill">${esc(tTime)}</span>` : ""}
              <span class="cf-chip">${esc(tTypeLbl)}</span>
              ${rem > 0 ? `<span class="cal-mini-pill alarm">${rem >= 1440 ? (isTr ? "1g" : "1d") : (rem >= 60 ? `${Math.round(rem / 60)}s` : `${rem}dk`)}</span>` : ""}
              ${rec ? `<span class="cal-mini-pill">${esc(rec)}</span>` : ""}
              ${person ? `<span class="cf-chip cf-chip-person">${esc(person)}</span>` : ""}
              ${t.group_name ? `<span class="cf-chip cf-chip-group">#${esc(t.group_name)}</span>` : ""}
              ${t.lead_name ? `<span class="cf-chip cf-chip-lead">${esc(t.lead_name)}</span>` : ""}
            </div>
            <button type="button" class="cf-port cf-port-out" data-port-out="${id}" title="${isTr ? "Buradan ok çiz" : "Draw arrow from here"}">&rarr;</button>
          </div>`;
      }).join("");

      const tryCreateLink = async (srcId, dstId) => {
        if (!srcId || !dstId || srcId === dstId) return;
        const lType = ($("cfLinkType") && $("cfLinkType").value) || state.cfLinkType || "next";
        try {
          const res = await apiPost("/api/tasks/links", { from_task_id: srcId, to_task_id: dstId, link_type: lType });
          state.bootstrap.task_links = res.task_links || [];
          state.cfLinkFromId = null;
          state.cfLinkMode = false;
          showToast(tr("cf_toast_linked", "Arrow connection saved."), "success");
          renderCalFlow();
          if (state.view === "dashboard") renderDashboard($("viewRoot"));
        } catch (err) {
          showToast(err.message, true);
        }
      };

      nodesLayer.querySelectorAll("[data-port-out]").forEach((btn) => {
        btn.onclick = (ev) => {
          ev.stopPropagation();
          const id = Number(btn.dataset.portOut);
          state.cfLinkFromId = state.cfLinkFromId === id ? null : id;
          state.cfLinkMode = state.cfLinkFromId != null;
          renderCalFlow();
        };
      });
      nodesLayer.querySelectorAll("[data-port-in]").forEach((btn) => {
        btn.onclick = (ev) => {
          ev.stopPropagation();
          if (state.cfLinkFromId != null) {
            tryCreateLink(Number(state.cfLinkFromId), Number(btn.dataset.portIn));
          }
        };
      });
      nodesLayer.querySelectorAll("[data-cf-toggle]").forEach((btn) => {
        btn.onclick = async (ev) => {
          ev.stopPropagation();
          const id = Number(btn.dataset.cfToggle);
          const task = tasks.find((x) => Number(x.id) === id);
          if (!task) return;
          const nextSt = task.status === "Completed" ? "Pending" : "Completed";
          try {
            const res = await apiPost("/api/tasks/status", { id, status: nextSt });
            state.bootstrap.tasks = res.tasks;
            state.bootstrap.task_links = res.task_links || state.bootstrap.task_links;
            state.bootstrap.open_task_count = res.open_count;
            renderCalFlow();
            updateChrome();
          } catch (err) { showToast(err.message, true); }
        };
      });
      nodesLayer.querySelectorAll("[data-cf-wa]").forEach((btn) => {
        btn.onclick = (ev) => {
          ev.stopPropagation();
          shareTaskToWhatsApp(Number(btn.dataset.cfWa));
        };
      });
      nodesLayer.querySelectorAll("[data-cf-del]").forEach((btn) => {
        btn.onclick = async (ev) => {
          ev.stopPropagation();
          const id = Number(btn.dataset.cfDel);
          try {
            const res = await apiPost("/api/tasks/delete", { id });
            state.bootstrap.tasks = res.tasks;
            state.bootstrap.task_links = res.task_links || [];
            state.bootstrap.open_task_count = res.open_count;
            renderCalFlow();
            updateChrome();
            if (state.view === "dashboard") renderDashboard($("viewRoot"));
          } catch (err) { showToast(err.message, true); }
        };
      });

      // Drag nodes smoothly + live redraw SVG arrows + persist to SQLite on drop
      nodesLayer.querySelectorAll(".cf-node").forEach((el) => {
        el.onpointerdown = (ev) => {
          if (ev.target.closest("button")) return;
          const id = Number(el.dataset.nodeId);
          if (state.cfLinkMode) {
            if (state.cfLinkFromId == null) {
              state.cfLinkFromId = id;
              renderCalFlow();
            } else {
              tryCreateLink(Number(state.cfLinkFromId), id);
            }
            return;
          }
          const startX = ev.clientX;
          const startY = ev.clientY;
          const orig = posMap.get(id) || { x: 44, y: 44 };
          let moved = false;
          el.setPointerCapture(ev.pointerId);
          el.classList.add("dragging");

          const onMove = (mev) => {
            const nx = Math.max(12, Math.round(orig.x + (mev.clientX - startX)));
            const ny = Math.max(12, Math.round(orig.y + (mev.clientY - startY)));
            if (Math.abs(nx - orig.x) > 3 || Math.abs(ny - orig.y) > 3) moved = true;
            el.style.left = `${nx}px`;
            el.style.top = `${ny}px`;
            posMap.set(id, { x: nx, y: ny });
            cfDrawEdges(tasks, links, posMap, null);
          };
          const onUp = async () => {
            el.classList.remove("dragging");
            el.removeEventListener("pointermove", onMove);
            el.removeEventListener("pointerup", onUp);
            if (!moved) {
              const tObj = (state.bootstrap.tasks || []).find((x) => Number(x.id) === id);
              if (tObj) openTaskDetailModal(tObj, tObj.due_date || state.calSelectedDay);
              return;
            }
            const np = posMap.get(id);
            const tObj = (state.bootstrap.tasks || []).find((x) => Number(x.id) === id);
            if (tObj) { tObj.pos_x = np.x; tObj.pos_y = np.y; }
            try {
              await apiPost("/api/tasks/layout", { positions: [{ id, pos_x: np.x, pos_y: np.y }] });
            } catch (err) {
              showToast(err.message, true);
            }
          };
          el.addEventListener("pointermove", onMove);
          el.addEventListener("pointerup", onUp);
        };
      });
    }

    cfDrawEdges(tasks, links, posMap, null);
  }

  function openCalFlowPlanner(scope) {
    const dlg = $("calFlowDialog");
    if (!dlg) return;
    state.cfScope = scope === "day" || scope === "month" ? scope : "all";
    state.cfLinkMode = false;
    state.cfLinkFromId = null;
    if (!state.calSelectedDay) state.calSelectedDay = new Date().toISOString().slice(0, 10);
    if ($("cfTaskDate")) $("cfTaskDate").value = state.calSelectedDay;
    if (!dlg.open) dlg.showModal();
    renderCalFlow();
  }

  function wireCalFlowEvents() {
    const dlg = $("calFlowDialog");
    if (!dlg) return;
    const closeBtn = $("btnCloseCalFlow");
    if (closeBtn) closeBtn.onclick = () => { state.cfLinkMode = false; state.cfLinkFromId = null; dlg.close(); };
    dlg.querySelectorAll("[data-cfscope]").forEach((b) => {
      b.onclick = () => { state.cfScope = b.dataset.cfscope; state.cfLinkFromId = null; renderCalFlow(); };
    });
    const gFilter = $("cfGroupFilter");
    if (gFilter) gFilter.onchange = () => { state.cfGroupFilter = gFilter.value; renderCalFlow(); };
    const addTBtn = $("btnCfAddTaskToggle");
    if (addTBtn) addTBtn.onclick = () => {
      const f = $("cfAddTaskForm");
      const g = $("cfAddGroupForm");
      if (g) g.hidden = true;
      if (f) { f.hidden = !f.hidden; if (!f.hidden && $("cfTaskTitle")) $("cfTaskTitle").focus(); }
    };
    const addGBtn = $("btnCfAddGroupToggle");
    if (addGBtn) addGBtn.onclick = () => {
      const g = $("cfAddGroupForm");
      const f = $("cfAddTaskForm");
      if (f) f.hidden = true;
      if (g) { g.hidden = !g.hidden; if (!g.hidden && $("cfNewGroupName")) $("cfNewGroupName").focus(); }
    };
    const addPBtn = $("btnCfAddPerson");
    if (addPBtn) addPBtn.onclick = () => openAuthModal("register", false);
    const linkBtn = $("btnCfLinkMode");
    if (linkBtn) linkBtn.onclick = () => {
      state.cfLinkMode = !state.cfLinkMode;
      state.cfLinkFromId = null;
      renderCalFlow();
    };
    const stage = $("cfCanvasStage");
    if (stage) {
      stage.onpointermove = (ev) => {
        if (state.cfLinkFromId == null) return;
        const rect = stage.getBoundingClientRect();
        const tasks = cfFilteredTasks();
        const links = (state.bootstrap && state.bootstrap.task_links) || [];
        const autoPos = cfComputeAutoPositions(tasks, links);
        const posMap = new Map();
        tasks.forEach((t) => {
          const id = Number(t.id);
          posMap.set(id, t.pos_x != null && t.pos_y != null ? { x: Number(t.pos_x), y: Number(t.pos_y) } : (autoPos.get(id) || { x: 44, y: 44 }));
        });
        cfDrawEdges(tasks, links, posMap, { x: ev.clientX - rect.left, y: ev.clientY - rect.top });
      };
    }
    const layoutBtn = $("btnCfAutoLayout");
    if (layoutBtn) layoutBtn.onclick = async () => {
      const tasks = cfFilteredTasks();
      const links = (state.bootstrap && state.bootstrap.task_links) || [];
      const posMap = cfComputeAutoPositions(tasks, links);
      const positions = [];
      posMap.forEach((p, id) => {
        positions.push({ id, pos_x: p.x, pos_y: p.y });
        const tObj = (state.bootstrap.tasks || []).find((x) => Number(x.id) === id);
        if (tObj) { tObj.pos_x = p.x; tObj.pos_y = p.y; }
      });
      try {
        await apiPost("/api/tasks/layout", { positions });
        showToast(tr("cf_toast_aligned", "Cards aligned and saved."), "success");
        renderCalFlow();
      } catch (err) { showToast(err.message, true); }
    };
    const addTForm = $("cfAddTaskForm");
    if (addTForm) addTForm.onsubmit = async (ev) => {
      ev.preventDefault();
      const title = ($("cfTaskTitle").value || "").trim();
      if (!title) return;
      const due = $("cfTaskDate").value || state.calSelectedDay || new Date().toISOString().slice(0, 10);
      const existing = cfFilteredTasks();
      const col = existing.length % 4;
      const row = Math.floor(existing.length / 4);
      try {
        const res = await apiPost("/api/tasks", {
          title,
          due_date: due,
          priority: $("cfTaskPriority").value || "Normal",
          owner_user: ($("cfTaskAssignee").value || "").trim(),
          group_name: ($("cfTaskGroup").value || "").trim(),
          lead_name: ($("cfTaskLead").value || "").trim(),
          company: (state.bootstrap && state.bootstrap.active_company) || "",
          pos_x: 44 + col * 290,
          pos_y: 44 + row * 144,
        });
        state.bootstrap.tasks = res.tasks;
        state.bootstrap.task_links = res.task_links || state.bootstrap.task_links || [];
        state.bootstrap.open_task_count = res.open_count;
        $("cfTaskTitle").value = "";
        state.calSelectedDay = due;
        updateChrome();
        renderCalFlow();
        if (state.view === "dashboard") renderDashboard($("viewRoot"));
      } catch (err) { showToast(err.message, true); }
    };
    const addGForm = $("cfAddGroupForm");
    if (addGForm) addGForm.onsubmit = async (ev) => {
      ev.preventDefault();
      const name = ($("cfNewGroupName").value || "").trim();
      if (!name) return;
      try {
        const res = await apiPost("/api/team/channels", {
          name,
          kind: "custom",
          wa_group_link: ($("cfNewGroupWa").value || "").trim(),
        });
        state.bootstrap.team = res.team;
        $("cfNewGroupName").value = "";
        $("cfNewGroupWa").value = "";
        addGForm.hidden = true;
        showToast(tr("cf_toast_group_ok", "Group created and synced to Team Chat."), "success");
        renderCalFlow();
      } catch (err) { showToast(err.message, true); }
    };
  }

  // ── Detailed Calendar Event Modal, WhatsApp Share & Live Alarm Engine ──
  function _playGentleChime() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = new AC();
      [523.25, 659.25].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.0001, ctx.currentTime + i * 0.14);
        gain.gain.exponentialRampToValueAtTime(0.06, ctx.currentTime + i * 0.14 + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + i * 0.14 + 0.35);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + i * 0.14);
        osc.stop(ctx.currentTime + i * 0.14 + 0.38);
      });
    } catch (_e) { /* audio optional */ }
  }

  async function shareTaskToWhatsApp(taskId) {
    const isTr = currentLang() === "tr";
    try {
      const res = await apiPost("/api/tasks/whatsapp-share", { id: taskId, lang: currentLang() });
      const msgTxt = res.message || "";
      if (navigator.clipboard && msgTxt) {
        try { await navigator.clipboard.writeText(msgTxt); } catch (_e) { /* ignore */ }
      }
      const targetUrl = res.wa_group_link || res.share_url;
      if (targetUrl) {
        window.open(targetUrl, "_blank", "noopener,noreferrer");
      }
      showToast(
        res.wa_group_link
          ? (isTr ? `WhatsApp mesajı kopyalandı & '#${res.group_name}' grubu açıldı.` : `Message copied & '#${res.group_name}' group opened.`)
          : (isTr ? "WhatsApp mesajı kopyalandı & gönderim penceresi açıldı." : "WhatsApp message copied & composer opened."),
        "success",
      );
    } catch (err) {
      showToast(err.message, true);
    }
  }

  function openTaskDetailModal(taskObj, defaultDate) {
    const dlg = $("taskDetailDialog");
    if (!dlg) return;
    const isTr = currentLang() === "tr";
    const bs = state.bootstrap || {};
    const t = taskObj || {};
    const isEdit = Boolean(t.id);

    $("tdTitle").textContent = isEdit
      ? (isTr ? "Planı / Etkinliği Düzenle" : "Edit Plan / Event")
      : (isTr ? "Detaylı Plan / Etkinlik Ekle" : "New Detailed Plan / Event");
    $("tdSub").textContent = isTr
      ? "Tarih, saat, alarm, iletişim türü, katılımcı, not ve WhatsApp grup paylaşımı."
      : "Date, time, reminder alarm, activity type, participants, notes & WhatsApp group dispatch.";
    $("tdId").value = isEdit ? String(t.id) : "";
    $("tdTitleInp").value = t.title || "";
    $("tdDateInp").value = (t.due_date || defaultDate || state.calSelectedDay || new Date().toISOString().slice(0, 10)).slice(0, 10);
    $("tdStartInp").value = (t.start_time || "").slice(0, 5);
    $("tdEndInp").value = (t.end_time || "").slice(0, 5);
    $("tdPrioSel").value = t.priority || "Normal";
    $("tdReminderSel").value = String(t.reminder_minutes || 0);
    $("tdRecSel").value = t.recurrence || "none";
    $("tdOwnerInp").value = t.owner_user || "";
    $("tdPartInp").value = t.participants || "";
    $("tdLocInp").value = t.location || "";
    $("tdUrlInp").value = t.meeting_url || "";
    $("tdNoteInp").value = t.note || "";

    const activeType = t.activity_type || "task";
    dlg.querySelectorAll("[data-tdtype]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.tdtype === activeType);
    });

    const gSel = $("tdGroupSel");
    const chans = ((bs.team && bs.team.channels) || []);
    gSel.innerHTML = `<option value="">${isTr ? "Grup seçilmedi" : "No group"}</option>` +
      chans.map((c) => `<option value="${esc(c.name)}" ${(t.group_name || "") === c.name ? "selected" : ""}>#${esc(c.name)}${c.wa_group_link ? " (WA)" : ""}</option>`).join("");

    const lSel = $("tdLeadSel");
    const leads = bs.leads || [];
    lSel.innerHTML = `<option value="">${isTr ? "Bağlı müşteri yok" : "No linked lead"}</option>` +
      leads.slice(0, 150).map((l) => `<option value="${esc(l.business_name)}" ${(t.lead_name || "") === l.business_name ? "selected" : ""}>${esc(l.business_name)}</option>`).join("");

    const dl = $("cfAssigneeList");
    if (dl && bs.auth && Array.isArray(bs.auth.users)) {
      dl.innerHTML = bs.auth.users.map((u) => `<option value="${esc(u.username)}">${esc(u.display_name || u.username)}</option>`).join("");
    }

    $("btnTdDelete").style.display = isEdit ? "inline-flex" : "none";
    $("btnTdWhatsApp").style.display = "inline-flex";
    const icsBtn = $("btnTdIcs");
    if (icsBtn) {
      if (isEdit) {
        icsBtn.style.display = "inline-flex";
        icsBtn.href = `/api/tasks/export.ics?id=${Number(t.id)}`;
        icsBtn.download = `findix365_event_${Number(t.id)}.ics`;
      } else {
        icsBtn.style.display = "none";
      }
    }
    $("btnTdSave").textContent = isEdit ? (isTr ? "Güncelle" : "Update Plan") : (isTr ? "Planı Kaydet" : "Save Plan");
    if (!dlg.open) dlg.showModal();
    $("tdTitleInp").focus();
  }

  function wireTaskDetailEvents() {
    const dlg = $("taskDetailDialog");
    if (!dlg) return;
    if ($("btnCloseTaskDetail")) $("btnCloseTaskDetail").onclick = () => dlg.close();
    const cfDetBtn = $("btnCfAddDetail");
    if (cfDetBtn) cfDetBtn.onclick = () => openTaskDetailModal(null, state.calSelectedDay);
    dlg.querySelectorAll("[data-tdtype]").forEach((btn) => {
      btn.onclick = () => {
        dlg.querySelectorAll("[data-tdtype]").forEach((b) => b.classList.toggle("active", b === btn));
      };
    });
    if ($("btnTdNotifPerm")) {
      $("btnTdNotifPerm").onclick = async () => {
        const isTr = currentLang() === "tr";
        if (!("Notification" in window)) {
          showToast(isTr ? "Bu tarayıcı masaüstü bildirimlerini desteklemiyor." : "Desktop notifications unavailable.", true);
          return;
        }
        const perm = await Notification.requestPermission();
        showToast(perm === "granted" ? (isTr ? "Masaüstü alarm bildirimleri açıldı." : "Desktop reminders enabled.") : (isTr ? "Bildirim izni verilmedi." : "Notification permission denied."), perm === "granted" ? "success" : "info");
      };
    }
    if ($("btnTdWhatsApp")) {
      $("btnTdWhatsApp").onclick = async () => {
        const editId = $("tdId").value ? Number($("tdId").value) : null;
        if (editId) {
          await shareTaskToWhatsApp(editId);
          return;
        }
        const title = ($("tdTitleInp").value || "").trim();
        if (!title) { showToast(currentLang() === "tr" ? "Önce başlık girin." : "Enter a title first.", true); return; }
        const actBtn = dlg.querySelector(".td-type-chip.active");
        try {
          const res = await apiPost("/api/tasks/whatsapp-share", {
            title,
            due_date: $("tdDateInp").value,
            start_time: $("tdStartInp").value,
            end_time: $("tdEndInp").value,
            activity_type: actBtn ? actBtn.dataset.tdtype : "task",
            priority: $("tdPrioSel").value,
            owner_user: $("tdOwnerInp").value.trim(),
            group_name: $("tdGroupSel").value,
            lead_name: $("tdLeadSel").value,
            participants: $("tdPartInp").value.trim(),
            location: $("tdLocInp").value.trim(),
            meeting_url: $("tdUrlInp").value.trim(),
            reminder_minutes: Number($("tdReminderSel").value || 0),
            recurrence: $("tdRecSel").value,
            note: $("tdNoteInp").value.trim(),
            lang: currentLang(),
          });
          if (navigator.clipboard && res.message) { try { await navigator.clipboard.writeText(res.message); } catch (_e) { /* ignore */ } }
          window.open(res.wa_group_link || res.share_url, "_blank", "noopener,noreferrer");
          showToast(currentLang() === "tr" ? "WhatsApp mesajı hazırlandı ve kopyalandı." : "WhatsApp message copied & opened.", "success");
        } catch (err) { showToast(err.message, true); }
      };
    }
    if ($("btnTdDelete")) {
      $("btnTdDelete").onclick = async () => {
        const id = Number($("tdId").value || 0);
        if (!id) return;
        try {
          const res = await apiPost("/api/tasks/delete", { id });
          state.bootstrap.tasks = res.tasks;
          state.bootstrap.task_links = res.task_links || [];
          state.bootstrap.open_task_count = res.open_count;
          dlg.close();
          updateChrome();
          renderCalFlow();
          if (state.view === "dashboard") renderDashboard($("viewRoot"));
          showToast(currentLang() === "tr" ? "Plan silindi." : "Plan deleted.", "success");
        } catch (err) { showToast(err.message, true); }
      };
    }
    const form = $("taskDetailForm");
    if (form) form.onsubmit = async (ev) => {
      ev.preventDefault();
      const isTr = currentLang() === "tr";
      const title = ($("tdTitleInp").value || "").trim();
      if (!title) return;
      const editId = $("tdId").value ? Number($("tdId").value) : null;
      const actBtn = dlg.querySelector(".td-type-chip.active");
      const payload = {
        title,
        due_date: $("tdDateInp").value,
        start_time: $("tdStartInp").value,
        end_time: $("tdEndInp").value,
        activity_type: actBtn ? actBtn.dataset.tdtype : "task",
        priority: $("tdPrioSel").value || "Normal",
        reminder_minutes: Number($("tdReminderSel").value || 0),
        recurrence: $("tdRecSel").value || "none",
        owner_user: ($("tdOwnerInp").value || "").trim(),
        group_name: ($("tdGroupSel").value || "").trim(),
        lead_name: ($("tdLeadSel").value || "").trim(),
        participants: ($("tdPartInp").value || "").trim(),
        location: ($("tdLocInp").value || "").trim(),
        meeting_url: ($("tdUrlInp").value || "").trim(),
        note: ($("tdNoteInp").value || "").trim(),
        company: (state.bootstrap && state.bootstrap.active_company) || "",
      };
      try {
        const res = editId
          ? await apiPost("/api/tasks/update", { id: editId, ...payload })
          : await apiPost("/api/tasks", payload);
        state.bootstrap.tasks = res.tasks;
        state.bootstrap.task_links = res.task_links || state.bootstrap.task_links || [];
        state.bootstrap.open_task_count = res.open_count;
        state.calSelectedDay = payload.due_date;
        dlg.close();
        showToast(editId ? (isTr ? "Plan güncellendi." : "Plan updated.") : (isTr ? "Detaylı plan kaydedildi." : "Detailed plan saved."), "success");
        updateChrome();
        renderCalFlow();
        if (state.view === "dashboard") renderDashboard($("viewRoot"));
      } catch (err) { showToast(err.message, true); }
    };
  }

  async function pollTaskReminders() {
    try {
      const auth = (state.bootstrap && state.bootstrap.auth) || {};
      if (auth.auth_required && !auth.authenticated) return;
      const res = await apiGet("/api/tasks/reminders");
      const list = (res && res.reminders) || [];
      if (!list.length) return;
      const isTr = currentLang() === "tr";
      for (const rem of list) {
        const tStr = rem.start_time ? ` (${rem.start_time})` : "";
        const msg = `${isTr ? "Hatırlatıcı" : "Reminder"}: ${rem.title}${tStr}`;
        showToast(msg, "info");
        _playGentleChime();
        if ("Notification" in window && Notification.permission === "granted") {
          try { new Notification("Findix365", { body: msg }); } catch (_e) { /* ignore */ }
        }
        try { await apiPost("/api/tasks/reminders/ack", { id: rem.id }); } catch (_e) { /* ignore */ }
      }
      renderNotificationsPopover();
    } catch (_e) { /* silent poll */ }
  }

  document.addEventListener("DOMContentLoaded", async () => {
    let savedTheme = "light";
    let savedWork = "on";
    try {
      savedTheme = localStorage.getItem("findix365_theme") || "light";
      savedWork = localStorage.getItem("findix365_work_status") || "on";
    } catch (_e) { /* ignore */ }
    applyTheme(savedTheme);
    applyWorkStatus(savedWork);
    tickClock();
    setInterval(tickClock, 15000);
    wireGlobalEvents();
    wireTaskDetailEvents();
    try {
      await refreshBootstrap();
      pollTaskReminders();
      setInterval(pollTaskReminders, 30000);
      const auth = (state.bootstrap && state.bootstrap.auth) || {};
      const prefs = (state.bootstrap && state.bootstrap.ui_prefs) || {};
      let localDone = false;
      try {
        localDone = localStorage.getItem("findix365_tour_done") === "1" || localStorage.getItem("findix24_tour_done") === "1";
      } catch (_err) { /* ignore */ }
      if ((!auth.auth_required || auth.authenticated) && !prefs.tour_completed && !localDone) {
        setTimeout(() => startTour(0), 450);
      }
    } catch (err) {
      $("viewRoot").innerHTML = `<div class="card"><h3>Failed to initialize Findix365</h3><p>${esc(err.message)}</p></div>`;
    }
  });
})();
