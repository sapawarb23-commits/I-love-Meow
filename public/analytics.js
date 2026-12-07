// Google Analytics 4 for I Love Meow.
// Tracks page views and anonymous interaction categories, never user-entered content.
// Only runs on the production domain. URL query strings and fragments are omitted.
(function () {
  'use strict';

  var measurementId = 'G-8CJ0ZY9Q8S';
  var allowedHosts = ['www.ilovemeow.in', 'ilovemeow.in'];
  var consentKey = 'ilm_analytics_consent';

  if (allowedHosts.indexOf(window.location.hostname) === -1) return;
  if (window.__ilmAnalyticsInitialized) return;
  window.__ilmAnalyticsInitialized = true;

  var pageLocation = window.location.origin + window.location.pathname;
  var pagePath = window.location.pathname;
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

  // Do not store analytics cookies or send analytics until the visitor opts in.
  var consent = 'unknown';
  try {
    consent = localStorage.getItem(consentKey) || 'unknown';
  } catch (error) {}

  gtag('consent', 'default', {
    analytics_storage: consent === 'accepted' ? 'granted' : 'denied',
    ad_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied',
    wait_for_update: 500
  });

  gtag('js', new Date());
  gtag('config', measurementId, {
    send_page_view: false,
    page_location: pageLocation,
    page_referrer: pageReferrer,
    page_title: document.title,
    allow_google_signals: false,
    allow_ad_personalization_signals: false
  });

  var tagLoaded = false;
  function loadGoogleTag() {
    if (tagLoaded) return;
    tagLoaded = true;
    var tagScript = document.createElement('script');
    tagScript.async = true;
    tagScript.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(measurementId);
    document.head.appendChild(tagScript);
  }

  var trackingEnabled = consent === 'accepted';
  var banner;

  // Also measure same-origin API usage by broad resource group and outcome.
  // Request URLs beyond the resource name, headers, bodies and response data are never sent.
  if (typeof window.fetch === 'function') {
    var originalFetch = window.fetch;
    window.fetch = function (input, init) {
      var requestUrl = typeof input === 'string' ? input : (input && input.url) || '';
      var requestMethod = (init && init.method) || (input && input.method) || 'GET';
      var resource = '';
      try {
        var parsedUrl = new URL(requestUrl, window.location.origin);
        if (parsedUrl.origin === window.location.origin && parsedUrl.pathname.indexOf('/api/') === 0) {
          var parts = parsedUrl.pathname.split('/').filter(Boolean);
          resource = parts[1] || 'unknown';
          if (!/^[a-z0-9_-]{1,32}$/i.test(resource)) resource = 'other';
        }
      } catch (error) {}

      var request = originalFetch.apply(this, arguments);
      if (!resource) return request;

      return request.then(function (response) {
        if (trackingEnabled) {
          gtag('event', 'ilm_api_action', {
            api_resource: resource,
            http_method: String(requestMethod).toUpperCase(),
            outcome: response.ok ? 'success' : 'error'
          });
        }
        return response;
      }, function (error) {
        if (trackingEnabled) {
          gtag('event', 'ilm_api_action', {
            api_resource: resource,
            http_method: String(requestMethod).toUpperCase(),
            outcome: 'network_error'
          });
        }
        throw error;
      });
    };
  }

  function sendPageView() {
    if (!trackingEnabled) return;
    gtag('event', 'page_view', {
      page_location: pageLocation,
      page_referrer: pageReferrer,
      page_title: document.title
    });
  }

  function trackInteraction(action, elementType, controlId) {
    if (!trackingEnabled) return;
    var params = {
      page_path: pagePath,
      interaction_type: action,
      element_type: elementType
    };
    // Only explicit, developer-authored identifiers are sent; never text or values.
    if (controlId) params.control_id = controlId;
    gtag('event', 'ilm_interaction', params);
  }

  // Explicit feature events use developer-authored labels only. Never pass user text,
  // account identifiers, URLs, file names, or form values to this function.
  window.ilmTrack = function (feature, action, details) {
    if (!trackingEnabled) return;
    if (!/^[a-z0-9_-]{1,32}$/i.test(feature) || !/^[a-z0-9_-]{1,40}$/i.test(action)) return;
    var params = { page_path: pagePath, feature: feature, action: action };
    if (details && typeof details === 'object') {
      if (['success','error','cancelled'].indexOf(details.outcome) !== -1) params.outcome = details.outcome;
      if (typeof details.score === 'number' && isFinite(details.score)) params.score = Math.max(0, Math.round(details.score));
      if (typeof details.duration_seconds === 'number' && isFinite(details.duration_seconds)) params.duration_seconds = Math.max(0, Math.round(details.duration_seconds));
      if (['easy','normal','hard','default'].indexOf(details.difficulty) !== -1) params.difficulty = details.difficulty;
      if (['focus','break'].indexOf(details.phase) !== -1) params.phase = details.phase;
      if (['fish','berry','cookie','wave','dance','sit','highfive','feed','play','pet','sleep','scratch','butterfly','yarn','water','black','white','cap','bow','none'].indexOf(details.item) !== -1) params.item = details.item;
    }
    gtag('event', 'ilm_feature_action', params);
  };

  function getSafeControlId(element) {
    var node = element && element.closest ? element.closest('[data-analytics-id]') : null;
    if (!node) return undefined;
    var value = node.getAttribute('data-analytics-id') || '';
    return /^[a-z0-9_-]{1,40}$/i.test(value) ? value : undefined;
  }

  // Delegated listeners cover static and dynamically-rendered controls, including
  // navigation, feed actions, games/canvas, Mochi, study controls and dialogs.
  document.addEventListener('click', function (event) {
    var target = event.target && event.target.closest
      ? event.target.closest('button, a, [role="button"], [data-interact], canvas, summary')
      : null;
    if (!target) return;
    var type = target.tagName ? target.tagName.toLowerCase() : 'control';
    trackInteraction('click', type, getSafeControlId(target));
  }, true);

  // Record that a non-text control changed, but never its selected value.
  document.addEventListener('focusin', function (event) {
    var target = event.target;
    if (target && target.matches && target.matches('input, textarea, select, [contenteditable="true"]')) {
      trackInteraction('focus', target.tagName.toLowerCase());
    }
  }, true);

  document.addEventListener('change', function (event) {
    var target = event.target;
    if (!target || !target.matches) return;
    if (target.matches('select, input[type="checkbox"], input[type="radio"], input[type="range"]')) {
      trackInteraction('change', target.tagName.toLowerCase(), getSafeControlId(target));
    }
  }, true);

  // Form submissions are counted without collecting field values, names or contents.
  document.addEventListener('submit', function (event) {
    var form = event.target;
    trackInteraction('submit', 'form', getSafeControlId(form));
  }, true);

  // Capture meaningful scroll milestones once per page, without recording scroll position.
  var scrollMilestones = {25:false, 50:false, 75:false, 90:false};
  function checkScrollDepth() {
    var doc = document.documentElement;
    var max = Math.max(1, doc.scrollHeight - window.innerHeight);
    var percent = Math.round((window.scrollY / max) * 100);
    [25, 50, 75, 90].forEach(function (milestone) {
      if (!scrollMilestones[milestone] && percent >= milestone) {
        scrollMilestones[milestone] = true;
        if (trackingEnabled) {
          gtag('event', 'scroll_depth', {page_path: pagePath, percent_scrolled: milestone});
        }
      }
    });
  }
  window.addEventListener('scroll', checkScrollDepth, {passive:true});

  function removeBanner() {
    if (banner && banner.parentNode) banner.parentNode.removeChild(banner);
    banner = null;
  }

  function showPrivacyButton() {
    if (document.getElementById('ilm-privacy-settings')) return;
    var button = document.createElement('button');
    button.id = 'ilm-privacy-settings';
    button.type = 'button';
    button.textContent = 'Privacy settings';
    button.setAttribute('aria-label', 'Change analytics privacy settings');
    button.style.cssText = 'position:fixed;z-index:99998;right:12px;bottom:12px;padding:7px 10px;border:1px solid #cdb9aa;border-radius:999px;background:#fff8f0;color:#34251f;font:12px system-ui,sans-serif;box-shadow:0 2px 10px rgba(0,0,0,.12);cursor:pointer';
    button.addEventListener('click', function () {
      try { localStorage.removeItem(consentKey); } catch (error) {}
      consent = 'unknown';
      trackingEnabled = false;
      gtag('consent', 'update', {
        analytics_storage: 'denied',
        ad_storage: 'denied',
        ad_user_data: 'denied',
        ad_personalization: 'denied'
      });
      button.parentNode.removeChild(button);
      showConsentBanner();
    });
    document.body.appendChild(button);
  }

  function setConsent(choice) {
    try { localStorage.setItem(consentKey, choice); } catch (error) {}
    trackingEnabled = choice === 'accepted';
    gtag('consent', 'update', {
      analytics_storage: trackingEnabled ? 'granted' : 'denied',
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied'
    });
    removeBanner();
    showPrivacyButton();
    if (trackingEnabled) {
      loadGoogleTag();
      sendPageView();
    }
  }

  function showConsentBanner() {
    if (consent !== 'unknown') {
      showPrivacyButton();
      if (trackingEnabled) {
        loadGoogleTag();
        sendPageView();
      }
      return;
    }

    banner = document.createElement('section');
    banner.setAttribute('role', 'dialog');
    banner.setAttribute('aria-live', 'polite');
    banner.setAttribute('aria-label', 'Analytics privacy choices');
    banner.style.cssText = 'position:fixed;z-index:99999;left:16px;right:16px;bottom:16px;max-width:680px;margin:0 auto;padding:16px 18px;background:#fff8f0;color:#34251f;border:1px solid #ead8ca;border-radius:16px;box-shadow:0 8px 32px rgba(0,0,0,.18);font:14px/1.5 system-ui,sans-serif';
    var message = document.createElement('p');
    message.textContent = 'Help us improve I Love Meow? Optional analytics measure page visits and feature interactions. We do not send post text, messages, passwords, form values or account identifiers to Google.';
    message.style.margin = '0 0 12px';
    var actions = document.createElement('div');
    actions.style.cssText = 'display:flex;gap:10px;flex-wrap:wrap';
    var accept = document.createElement('button');
    accept.type = 'button';
    accept.textContent = 'Allow analytics';
    accept.style.cssText = 'padding:9px 14px;border:0;border-radius:10px;background:#ff914d;color:#24160e;font-weight:700;cursor:pointer';
    accept.addEventListener('click', function () { setConsent('accepted'); });
    var reject = document.createElement('button');
    reject.type = 'button';
    reject.textContent = 'Essential only';
    reject.style.cssText = 'padding:9px 14px;border:1px solid #cdb9aa;border-radius:10px;background:transparent;color:inherit;font-weight:600;cursor:pointer';
    reject.addEventListener('click', function () { setConsent('rejected'); });
    actions.appendChild(accept);
    actions.appendChild(reject);
    banner.appendChild(message);
    banner.appendChild(actions);
    document.body.appendChild(banner);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', showConsentBanner, {once:true});
  } else {
    showConsentBanner();
  }
})();
