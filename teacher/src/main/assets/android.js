// Android opens the system document picker. Only report success after the write completes.
window.saveAndroidFile = (blob, name) => new Promise((resolve, reject) => {
  if (window.exportResult) {
    resolve(false);
    return;
  }
  window.exportResult = saved => {
    delete window.exportResult;
    resolve(saved);
  };
  const reader = new FileReader();
  reader.onerror = () => window.exportResult(false);
  reader.onload = () => {
    try {
      AndroidBridge.saveDataUrl(reader.result, name, blob.type || 'application/octet-stream');
    } catch (error) {
      delete window.exportResult;
      reject(error);
    }
  };
  reader.readAsDataURL(blob);
});

window.quickGradeBack = () => {
  const dialog = document.querySelector('dialog[open]');
  if (dialog) dialog.close();
  else if (document.querySelector('#cameraOverlay.open')) window.quickGradeStop();
  else if (document.querySelector('#imageModal.open')) document.getElementById('closeModal').click();
  else if (document.querySelector('.page.active:not(#home)')) document.querySelector('[data-page=home]').click();
  else if (document.querySelector('#inviteForm:not([hidden])')) document.getElementById('switchLogin').click();
  else return false;
  return true;
};

// Older phones may have a factory WebView that cannot parse modern modules.
window.addEventListener('load', () => {
  setTimeout(() => {
    const gate = document.getElementById('gate');
    const notice = document.getElementById('gateNotice');
    if (gate && !gate.querySelector('form:not([hidden])') && !notice.textContent) {
      notice.textContent = 'Update Android System WebView in Google Play, then reopen QuickGrade.';
    }
  }, 5000);
});
