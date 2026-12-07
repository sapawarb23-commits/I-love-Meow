// Google Analytics 4 for I Love Meow.
// Only runs on the production domain. Query strings and URL fragments are
// deliberately omitted from page_location and page_referrer to avoid sending
// usernames or other potentially personal values in URLs to Google Analytics.
(function () {
  'use strict';

  var measurementId = 'G-8CJ0ZY9Q8S';
  var allowedHosts = ['www.ilovemeow.in', 'ilovemeow.in'];

  if (allowedHosts.indexOf(window.location.hostname) === -1) return;
  if (window.__ilmAnalyticsInitialized) return;
  window.__ilmAnalyticsInitialized = true;

  var pageLocation = window.location.origin + window.location.pathname;
  var pageReferrer = '';

  try {
    if (document.referrer) {
      var referrerUrl = new URL(document.referrer);
      pageReferrer = referrerUrl.origin + referrerUrl.pathname;
    }
  } catch (error) {
    pageReferrer = '';
  }

  window.dataLayer = window.dataLayer || [];
  function gtag() {
    window.dataLayer.push(arguments);
  }
  window.gtag = gtag;

  gtag('js', new Date());
  gtag('config', measurementId, {
    page_location: pageLocation,
    page_referrer: pageReferrer,
    page_title: document.title,
    allow_google_signals: false,
    allow_ad_personalization_signals: false
  });

  var tagScript = document.createElement('script');
  tagScript.async = true;
  tagScript.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(measurementId);
  document.head.appendChild(tagScript);
})();
