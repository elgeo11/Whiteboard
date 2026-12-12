(() => {
  'use strict';

  const config = window.SIMPLE_WHITEBOARD_SUPABASE_CONFIG || {};
  const url = typeof config.url === 'string' ? config.url.trim() : '';
  const key = typeof config.publishableKey === 'string'
    ? config.publishableKey.trim()
    : '';

  window.simpleWhiteboardSupabase = null;
  window.simpleWhiteboardSupabaseConfigured = false;

  if (!url || !key) {
    console.info(
      '[SimpleWhiteboard] Supabase is not configured yet. ' +
      'Add the project URL and publishable key to supabase-config.js.'
    );
    return;
  }

  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(url)) {
    console.error('[SimpleWhiteboard] Supabase URL is invalid.');
    return;
  }

  if (!window.supabase || typeof window.supabase.createClient !== 'function') {
    console.error(
      '[SimpleWhiteboard] Supabase SDK did not load. Check the network connection.'
    );
    return;
  }

  try {
    window.simpleWhiteboardSupabase = window.supabase.createClient(url, key, {
      auth: {
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: true
      }
    });
    window.simpleWhiteboardSupabaseConfigured = true;
    window.dispatchEvent(new CustomEvent('simplewhiteboard:supabase-ready'));
    console.info('[SimpleWhiteboard] Supabase client initialized.');
  } catch (error) {
    console.error('[SimpleWhiteboard] Supabase initialization failed:', error);
  }
})();
