(function () {
  "use strict";

  var SEED_FOLDERS = [];
  var SEED_MATERIALS = [];
  var SEED_PROGRAMS = [
    {
      id: "prog-modupdf",
      featured: true,
      title: "ModuPDF",
      version: "1.0",
      platform: "Web Uygulaması • Ücretsiz",
      description: "Kurulum gerektirmeden tarayıcıda çalışan, çevrimdışı modüler PDF düzenleyici. Metin, görsel ve tablo düzenleme desteği sunar.",
      url: "./ModuPDF/",
      icon: "./assets/modupdf-icon.svg"
    }
  ];

  window.ELTOwari = {
    version: "3.0.0-portal",
    Registry: {
      modules: {},
      registerModule: function (id, initFn) {
        this.modules[id] = initFn;
        try { initFn(window.ELTOwari); } catch (err) { console.error("Module init error:", id, err); }
      }
    },
    State: {
      currentView: "HOME", // "HOME" | "EDUCATION_HUB" | "GRADE_VIEW" | "PROGRAMS_HUB"
      activeGrade: null,
      settings: { soundVolume: 0.7, muted: true }
    },
    SeedData: {
      folders: SEED_FOLDERS,
      materials: SEED_MATERIALS,
      programs: SEED_PROGRAMS
    },
    Utils: {
      esc: function (str) {
        return String(str == null ? "" : str)
          .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
      },
      toast: function (msg) {
        var box = document.getElementById("elt-toast-container");
        if (!box) {
          box = document.createElement("div");
          box.id = "elt-toast-container";
          box.className = "toast-container";
          document.body.appendChild(box);
        }
        var item = document.createElement("div");
        item.className = "toast-item";
        item.textContent = msg;
        box.appendChild(item);
        setTimeout(function () { if (item.parentNode) item.parentNode.removeChild(item); }, 3000);
      },
      openModal: function (html) {
        var root = document.getElementById("modal-root");
        root.innerHTML = '<div class="modal-backdrop" id="active-modal-backdrop"><div class="modal-card">' + html + "</div></div>";
        var bd = document.getElementById("active-modal-backdrop");
        bd.addEventListener("click", function (e) { if (e.target === bd) window.ELTOwari.Utils.closeModal(); });
      },
      closeModal: function () {
        var root = document.getElementById("modal-root");
        if (root) root.innerHTML = "";
      }
    }
  };
})();
