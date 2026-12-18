/**
 * Shared Web Connection Layer for Archify Incremental Code Graphs.
 * Centralizes backend endpoint resolution (?api=, window.__ARCHIFY_API_BASE__, <meta name="archify-api-base">),
 * cross-page link propagation, JSON API calls, and SSE (/events) live stream subscriptions.
 */
(function initArchifyWebClient(globalScope) {
  function createArchifyWebClient(options = {}) {
    const search = options.search ?? globalScope.location?.search ?? '';
    const params = new URLSearchParams(search);
    const metaApi = globalScope.document?.querySelector('meta[name="archify-api-base"]')?.content || '';
    const configuredApi = options.apiBase ?? params.get('api') ?? globalScope.__ARCHIFY_API_BASE__ ?? metaApi ?? '';
    const apiBase = String(configuredApi || '').trim().replace(/\/+$/, '');

    function apiUrl(pathname) {
      const normalized = pathname.startsWith('/') ? pathname : '/' + pathname;
      return apiBase + normalized;
    }

    function resolveBackendUrl(urlOrPath) {
      if (!urlOrPath) return '';
      return /^https?:\/\//i.test(urlOrPath) ? urlOrPath : apiUrl(urlOrPath);
    }

    function withApi(pathname) {
      if (!apiBase) return pathname;
      return pathname + (pathname.includes('?') ? '&' : '?') + 'api=' + encodeURIComponent(apiBase);
    }

    async function fetchJson(pathname, init = {}) {
      const response = await fetch(apiUrl(pathname), {
        cache: 'no-store',
        ...init,
      });
      const text = await response.text();
      let payload;
      try { payload = JSON.parse(text); } catch {
        // Say WHICH request came back as a web page: it is nearly always a port that is not serving this project's latest backend.
        const kind = /^\s*<(!doctype|html)/i.test(text) ? '网页（HTML）' : '非 JSON 内容';
        throw new Error(`${pathname} 返回了${kind}而不是 JSON（HTTP ${response.status}）：多半是这个端口上跑的不是本项目最新的后端，请重启后端后刷新页面`);
      }
      return { ok: response.ok, status: response.status, data: payload, response };
    }

    function connectEvents({ since = 0, handlers = {}, onError } = {}) {
      const streamUrl = apiUrl('/events?since=' + encodeURIComponent(String(since)));
      const source = new EventSource(streamUrl);
      for (const [eventName, handler] of Object.entries(handlers)) {
        if (typeof handler !== 'function') continue;
        source.addEventListener(eventName, event => {
          let parsed = event.data;
          try {
            parsed = JSON.parse(event.data);
          } catch {
            // Keep raw string when payload is not JSON.
          }
          handler(parsed, event);
        });
      }
      if (typeof onError === 'function') {
        source.onerror = onError;
      }
      return source;
    }

    function bindApiBadge(badgeElement, prefix = 'API ') {
      if (!badgeElement) return;
      if (apiBase) {
        badgeElement.hidden = false;
        badgeElement.textContent = prefix + apiBase;
      } else {
        badgeElement.hidden = true;
      }
    }

    return Object.freeze({
      apiBase,
      params,
      apiUrl,
      resolveBackendUrl,
      withApi,
      fetchJson,
      connectEvents,
      bindApiBadge,
    });
  }

  globalScope.createArchifyWebClient = createArchifyWebClient;
  globalScope.ArchifyClient = createArchifyWebClient();
})(typeof window !== 'undefined' ? window : globalThis);
