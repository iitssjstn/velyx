// Dutch when the device or the last used account is Dutch; English otherwise.
(function () {
  var lang;
  try {
    lang = localStorage.getItem('velyx.language') || navigator.language || 'en';
  } catch {
    lang = navigator.language || 'en';
  }
  if (/^nl/i.test(lang)) {
    document.documentElement.lang = 'nl';
    document.getElementById('title').textContent = 'Vidalune is niet bereikbaar';
    document.getElementById('text').textContent = 'De verbinding is even weg. Vidalune probeert het vanzelf opnieuw. Duurt het lang, controleer dan je internetverbinding of dat de server draait.';
    document.getElementById('retry').textContent = 'Opnieuw proberen';
  }
  document.getElementById('retry').addEventListener('click', function () {
    location.reload();
  });
  // Back by itself once the server (or what stands in front of it) answers again.
  (function again() {
    setTimeout(function () {
      fetch(location.href, { method: 'HEAD', cache: 'no-store' }).then(
        function (res) {
          if (res.status < 502 || res.status > 504) location.reload();
          else again();
        },
        again,
      );
    }, 2000);
  })();
})();
