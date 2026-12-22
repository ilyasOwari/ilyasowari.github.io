(function () {
  "use strict";

  window.ELTOwari.Registry.registerModule("ui-home-portal", function (app) {
    var esc = app.Utils.esc;
    var GRADES = [
      { id: "5", cls: "edu-grade-5", title: "5. Sınıf" },
      { id: "6", cls: "edu-grade-6", title: "6. Sınıf" },
      { id: "7", cls: "edu-grade-7", title: "7. Sınıf" },
      { id: "8", cls: "edu-grade-8", title: "8. Sınıf" }
    ];

    function renderHeader() {
      var header = document.getElementById("app-header");
      if (!header) return;
      header.innerHTML =
        '<a class="brand-logo-group" id="hdr-brand-home" href="#/" title="Ana Sayfa">' +
          '<svg class="brand-monogram" aria-hidden="true"><use href="#svg-eo-logo"></use></svg>' +
          '<span class="brand-title">İlyas Owari</span>' +
        '</a>' +
        '<div class="header-right-controls">' +
          '<button type="button" class="header-pill-btn" id="hdr-fullscreen-btn" data-fs-btn="1" title="Tam Ekran">' +
            '<svg aria-hidden="true"><use href="#svg-icon-fullscreen"></use></svg>' +
            '<span class="hdr-fs-label">Tam Ekran</span>' +
          '</button>' +
          '<button type="button" class="header-pill-btn" id="hdr-about-btn" title="Hakkında">' +
            '<svg aria-hidden="true"><use href="#svg-icon-info"></use></svg>' +
            '<span>Hakkında</span>' +
          '</button>' +
          '<button type="button" class="teacher-avatar-btn" id="hdr-profile-btn" title="İlyas Owari">' +
            '<svg aria-hidden="true"><use href="#svg-teacher-avatar"></use></svg>' +
          '</button>' +
        '</div>';

      document.getElementById("hdr-brand-home").onclick = function (e) {
        e.preventDefault();
        navigate("HOME");
      };
      document.getElementById("hdr-about-btn").onclick = openAboutModal;
      document.getElementById("hdr-profile-btn").onclick = openAboutModal;
      document.getElementById("hdr-fullscreen-btn").onclick = function () {
        if (!document.fullscreenElement) {
          document.documentElement.requestFullscreen && document.documentElement.requestFullscreen();
        } else {
          document.exitFullscreen && document.exitFullscreen();
        }
      };
    }

    function viewToHash(view, gradeId) {
      if (view === "EDUCATION_HUB") return "#/egitim";
      if (view === "GRADE_VIEW" && gradeId) return "#/egitim/" + gradeId;
      if (view === "PROGRAMS_HUB") return "#/programlar";
      return "#/";
    }

    function applyRouteFromHash() {
      var h = (window.location.hash || "").replace(/^#\/?/, "").trim();
      if (h === "egitim") {
        app.State.currentView = "EDUCATION_HUB";
        app.State.activeGrade = null;
      } else if (/^egitim\/([5-8])$/.test(h)) {
        app.State.currentView = "GRADE_VIEW";
        app.State.activeGrade = RegExp.$1;
      } else if (h === "programlar") {
        app.State.currentView = "PROGRAMS_HUB";
        app.State.activeGrade = null;
      } else {
        app.State.currentView = "HOME";
        app.State.activeGrade = null;
      }
      renderCurrentView();
    }

    function navigate(view, gradeId) {
      app.State.currentView = view;
      app.State.activeGrade = gradeId || null;
      var targetHash = viewToHash(view, gradeId);
      if (window.location.hash !== targetHash) {
        try { window.history.pushState(null, "", targetHash); } catch (err) { window.location.hash = targetHash; }
      }
      renderCurrentView();
    }

    function renderCurrentView() {
      var view = app.State.currentView;
      document.body.className = view === "HOME" ? "view-home" : "view-explorer";
      var vp = document.getElementById("main-viewport");
      if (!vp) return;
      if (view === "EDUCATION_HUB") renderEducationHub(vp);
      else if (view === "GRADE_VIEW") renderGradeView(vp, app.State.activeGrade);
      else if (view === "PROGRAMS_HUB") renderProgramsHub(vp);
      else renderHome(vp);
    }

    function renderHome(vp) {
      vp.innerHTML =
        '<section class="home-portal-stage">' +
          '<h1 class="home-section-heading">Bir Bölüm Seçin</h1>' +
          '<p class="home-section-subtitle">Devam etmek istediğiniz alanı seçin</p>' +
          '<div class="portal-hub-grid">' +
            '<button type="button" class="portal-hub-card" id="card-education-hub">' +
              '<span class="portal-card-icon-wrap">' +
                '<svg class="portal-card-svg" viewBox="0 0 88 76" aria-hidden="true"><use href="#svg-icon-book"></use></svg>' +
              '</span>' +
              '<span class="portal-card-text">' +
                '<span class="portal-card-title">Eğitim</span>' +
                '<span class="portal-card-desc">5, 6, 7 ve 8. Sınıf</span>' +
              '</span>' +
            '</button>' +
            '<a class="portal-hub-card is-featured" id="card-modupdf" href="./ModuPDF/">' +
              '<span class="hub-free-badge">Ücretsiz</span>' +
              '<span class="portal-card-icon-wrap">' +
                '<img class="portal-card-img" src="./assets/modupdf-icon.svg" alt="ModuPDF logosu">' +
              '</span>' +
              '<span class="portal-card-text">' +
                '<span class="portal-card-title">ModuPDF</span>' +
                '<span class="portal-card-desc">Modüler PDF Düzenleyici</span>' +
              '</span>' +
            '</a>' +
            '<button type="button" class="portal-hub-card" id="card-programs-hub">' +
              '<span class="portal-card-icon-wrap">' +
                '<svg class="portal-card-svg" viewBox="0 0 88 76" aria-hidden="true"><use href="#svg-icon-laptop"></use></svg>' +
              '</span>' +
              '<span class="portal-card-text">' +
                '<span class="portal-card-title">Programlar</span>' +
                '<span class="portal-card-desc">Yazılımlar &amp; Dijital Araçlar</span>' +
              '</span>' +
            '</button>' +
          '</div>' +
        '</section>';

      document.getElementById("card-education-hub").onclick = function () {
        app.Audio && app.Audio.play("click");
        navigate("EDUCATION_HUB");
      };
      document.getElementById("card-programs-hub").onclick = function () {
        app.Audio && app.Audio.play("click");
        navigate("PROGRAMS_HUB");
      };
    }

    function renderEducationHub(vp) {
      vp.innerHTML =
        '<section class="explorer-workspace">' +
          '<div class="explorer-toolbar">' +
            '<div class="explorer-left-nav">' +
              '<button type="button" class="btn-glass" id="edu-back-home">' +
                '<svg aria-hidden="true"><use href="#svg-icon-back"></use></svg>' +
                '<span>Ana Sayfa</span>' +
              '</button>' +
              '<div class="breadcrumb-bar">' +
                '<button type="button" class="breadcrumb-crumb" id="edu-crumb-home">Ana Sayfa</button>' +
                '<span>›</span>' +
                '<span class="breadcrumb-current">Eğitim</span>' +
              '</div>' +
            '</div>' +
          '</div>' +
          '<div class="edu-grade-grid">' +
            GRADES.map(function (g) {
              return '<button type="button" class="edu-grade-card ' + g.cls + '" data-grade="' + g.id + '">' +
                '<span class="edu-grade-num">' + g.id + '</span>' +
                '<span class="edu-grade-title">' + g.title + '</span>' +
                '<span class="edu-grade-sub">İçerikler yakında</span>' +
              '</button>';
            }).join("") +
          '</div>' +
        '</section>';

      document.getElementById("edu-back-home").onclick = function () { navigate("HOME"); };
      document.getElementById("edu-crumb-home").onclick = function () { navigate("HOME"); };
      vp.querySelectorAll("[data-grade]").forEach(function (btn) {
        btn.onclick = function () {
          app.Audio && app.Audio.play("click");
          navigate("GRADE_VIEW", btn.getAttribute("data-grade"));
        };
      });
    }

    function renderGradeView(vp, gradeId) {
      var found = GRADES.find(function (g) { return g.id === String(gradeId); }) || GRADES[0];
      vp.innerHTML =
        '<section class="explorer-workspace">' +
          '<div class="explorer-toolbar">' +
            '<div class="explorer-left-nav">' +
              '<button type="button" class="btn-glass" id="grd-back-edu">' +
                '<svg aria-hidden="true"><use href="#svg-icon-back"></use></svg>' +
                '<span>Eğitim</span>' +
              '</button>' +
              '<div class="breadcrumb-bar">' +
                '<button type="button" class="breadcrumb-crumb" id="grd-crumb-home">Ana Sayfa</button>' +
                '<span>›</span>' +
                '<button type="button" class="breadcrumb-crumb" id="grd-crumb-edu">Eğitim</button>' +
                '<span>›</span>' +
                '<span class="breadcrumb-current">' + esc(found.title) + '</span>' +
              '</div>' +
            '</div>' +
          '</div>' +
          '<div class="empty-state-card">' +
            '<span class="edu-grade-num ' + found.cls + '" style="width:58px;height:58px;font-size:24px;margin-bottom:4px">' + esc(found.id) + '</span>' +
            '<div class="empty-state-title">' + esc(found.title) + '</div>' +
            '<p class="empty-state-desc">Bu bölümde henüz içerik bulunmuyor.</p>' +
          '</div>' +
        '</section>';

      document.getElementById("grd-back-edu").onclick = function () { navigate("EDUCATION_HUB"); };
      document.getElementById("grd-crumb-edu").onclick = function () { navigate("EDUCATION_HUB"); };
      document.getElementById("grd-crumb-home").onclick = function () { navigate("HOME"); };
    }

    function renderProgramsHub(vp) {
      var db = app.Storage.getDB();
      var items = db.programs || [];
      vp.innerHTML =
        '<section class="explorer-workspace">' +
          '<div class="explorer-toolbar">' +
            '<div class="explorer-left-nav">' +
              '<button type="button" class="btn-glass" id="prog-back-home">' +
                '<svg aria-hidden="true"><use href="#svg-icon-back"></use></svg>' +
                '<span>Ana Sayfa</span>' +
              '</button>' +
              '<div class="breadcrumb-bar">' +
                '<button type="button" class="breadcrumb-crumb" id="prog-crumb-home">Ana Sayfa</button>' +
                '<span>›</span>' +
                '<span class="breadcrumb-current">Programlar</span>' +
              '</div>' +
            '</div>' +
          '</div>' +
          items.map(function (p) {
            return '<div class="program-flagship-card">' +
              '<img class="program-flagship-icon" src="' + esc(p.icon || "./assets/modupdf-icon.svg") + '" alt="' + esc(p.title) + ' logosu">' +
              '<div class="program-flagship-body">' +
                '<div class="program-badge-row">' +
                  '<span class="pill-tag">' + esc(p.platform) + '</span>' +
                  '<span class="program-version">v' + esc(p.version) + '</span>' +
                '</div>' +
                '<h2 class="program-flagship-title">' + esc(p.title) + '</h2>' +
                '<p class="program-flagship-desc">' + esc(p.description) + '</p>' +
                '<div class="program-flagship-actions">' +
                  '<a class="btn-primary" href="' + esc(p.url) + '">Uygulamayı Aç</a>' +
                '</div>' +
              '</div>' +
            '</div>';
          }).join("") +
        '</section>';

      document.getElementById("prog-back-home").onclick = function () { navigate("HOME"); };
      document.getElementById("prog-crumb-home").onclick = function () { navigate("HOME"); };
    }

    function openAboutModal() {
      app.Utils.openModal(
        '<div class="modal-header">' +
          '<h3 class="modal-title">Hakkında</h3>' +
          '<button type="button" class="modal-close-btn" id="ab-cls" aria-label="Kapat">✕</button>' +
        '</div>' +
        '<p class="about-text"><strong>İlyas Owari</strong> — eğitim içerikleri ve tarayıcı tabanlı ücretsiz dijital araçların tek çatı altında toplandığı kişisel platform.</p>' +
        '<div class="about-meta-box">' +
          '<div>' +
            '<div class="about-meta-title">ModuPDF</div>' +
            '<div class="about-meta-sub">Kurulumsuz, çevrimdışı modüler PDF düzenleyici.</div>' +
          '</div>' +
          '<a class="btn-primary" href="./ModuPDF/" style="padding:8px 14px;font-size:13px">Aç</a>' +
        '</div>'
      );
      document.getElementById("ab-cls").onclick = app.Utils.closeModal;
    }

    app.HomePortal = { renderHeader: renderHeader, navigate: navigate };
    window.addEventListener("hashchange", applyRouteFromHash);
    document.addEventListener("DOMContentLoaded", function () {
      renderHeader();
      applyRouteFromHash();
    });
  });
})();
