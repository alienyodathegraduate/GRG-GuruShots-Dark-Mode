"use strict";

const toggleButton = document.getElementById("toggleButton");
const statusText = document.getElementById("statusText");
const statusDot = document.getElementById("statusDot");

function render(enabled) {
  statusText.textContent = enabled ? "Dark mode is on" : "Dark mode is off";
  statusDot.className = `status-dot ${enabled ? "on" : "off"}`;
  toggleButton.textContent = enabled ? "Turn dark mode off" : "Turn dark mode on";
}

chrome.storage.local.get({ enabled: true }, (settings) => {
  render(settings.enabled !== false);
});

toggleButton.addEventListener("click", () => {
  chrome.storage.local.get({ enabled: true }, (settings) => {
    const nextValue = settings.enabled === false;
    chrome.storage.local.set({ enabled: nextValue }, () => render(nextValue));
  });
});
