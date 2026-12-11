/* Runs before the app bundle so a failed script load cannot leave an empty page. */
(function () {
  function report(detail) {
    var status = document.getElementById('startup-status');
    if (!status) return;
    status.querySelector('h1').textContent = 'OmniReader could not finish opening';
    document.getElementById('startup-message').textContent = 'The phone reached your PC, but the reader did not start.';
    document.getElementById('startup-help').hidden = false;
    document.getElementById('startup-detail').textContent = detail;
  }
  window.addEventListener('error', function (event) {
    if (event.target && event.target.tagName === 'SCRIPT') report('A reader script could not load. Try reloading the page.');
    else if (event.message) report(event.message);
  }, true);
  window.addEventListener('unhandledrejection', function (event) {
    report(event.reason && event.reason.message ? event.reason.message : 'The reader failed during startup.');
  });
  setTimeout(function () { report('The reader has not started after 15 seconds.'); }, 15000);
}());
