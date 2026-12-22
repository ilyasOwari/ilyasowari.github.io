(function () {
  "use strict";

  window.ELTOwari.Registry.registerModule("core-storage", function (app) {
    var LS_PORTAL_KEY = "ELTOwari_Portal_v5";
    var LEGACY_KEYS = ["ELTOwari_Portal_v1", "ELTOwari_Portal_v2", "ELTOwari_Portal_v3", "ELTOwari_Portal_v4"];
    var catalog = null;

    function clone(obj) { return JSON.parse(JSON.stringify(obj)); }

    function clearLegacyStorage() {
      try {
        LEGACY_KEYS.forEach(function (k) { localStorage.removeItem(k); });
      } catch (err) {}
    }

    function loadCatalog() {
      if (catalog) return catalog;
      clearLegacyStorage();
      catalog = {
        folders: clone(app.SeedData.folders),
        materials: clone(app.SeedData.materials),
        programs: clone(app.SeedData.programs)
      };
      try {
        localStorage.setItem(LS_PORTAL_KEY, JSON.stringify(catalog));
      } catch (err) {}
      return catalog;
    }

    app.Storage = {
      getDB: loadCatalog
    };

    loadCatalog();
  });
})();
