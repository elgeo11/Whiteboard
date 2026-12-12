(() => {
  'use strict';

  const client = window.simpleWhiteboardSupabase;
  const button = document.getElementById('accountButton');
  const modal = document.getElementById('accountModal');
  const closeButton = document.getElementById('closeAccountModal');
  const modeSwitch = document.getElementById('accountModeSwitch');
  const signInMode = document.getElementById('signInMode');
  const signUpMode = document.getElementById('signUpMode');
  const form = document.getElementById('accountForm');
  const usernameField = document.getElementById('usernameField');
  const usernameInput = document.getElementById('accountUsername');
  const emailInput = document.getElementById('accountEmail');
  const passwordInput = document.getElementById('accountPassword');
  const passwordVisibilityButton = document.getElementById('togglePasswordVisibility');
  const submitButton = document.getElementById('accountSubmit');
  const feedback = document.getElementById('accountFeedback');
  const intro = document.getElementById('accountIntro');
  const signedInPanel = document.getElementById('accountSignedIn');
  const displayName = document.getElementById('accountDisplayName');
  const emailDisplay = document.getElementById('accountEmailDisplay');
  const signOutButton = document.getElementById('signOutButton');

  let mode = 'signin';
  let currentUser = null;
  let currentProfile = null;

  function setFeedback(message, kind = '') {
    feedback.textContent = message;
    feedback.className = 'account-feedback' + (kind ? ' ' + kind : '');
  }

  function setMode(nextMode) {
    mode = nextMode;
    const creating = mode === 'signup';
    signInMode.classList.toggle('active', !creating);
    signUpMode.classList.toggle('active', creating);
    usernameField.hidden = !creating;
    usernameInput.required = creating;
    usernameInput.autocomplete = creating ? 'username' : 'off';
    passwordInput.autocomplete = creating ? 'new-password' : 'current-password';
    submitButton.textContent = creating ? 'Create account' : 'Sign in';
    intro.textContent = creating
      ? 'Choose a unique username to create your SimpleWhiteboard account.'
      : 'Sign in to publish work and manage your public profile.';
    setFeedback('');
  }

  function openModal() {
    modal.hidden = false;
    if (currentUser) showSignedIn();
    else {
      signedInPanel.hidden = true;
      modeSwitch.hidden = false;
      form.hidden = false;
      emailInput.focus();
    }
  }

  function closeModal() {
    modal.hidden = true;
    setFeedback('');
  }

  function showSignedIn() {
    modeSwitch.hidden = true;
    form.hidden = true;
    signedInPanel.hidden = false;
    intro.textContent = 'You are signed in and can publish your whiteboard projects.';
    displayName.textContent = currentProfile?.display_name || (currentProfile?.username ? '@' + currentProfile.username : 'Your account');
    emailDisplay.textContent = currentUser?.email || '';
    button.textContent = currentProfile?.username ? '@' + currentProfile.username : 'Account';
  }

  async function loadProfile(user) {
    if (!client || !user) return null;
    const { data, error } = await client.from('profiles')
      .select('username, display_name, bio, avatar_path')
      .eq('id', user.id)
      .maybeSingle();
    if (error) throw error;
    return data;
  }

  async function refreshSession(session) {
    currentUser = session?.user || null;
    currentProfile = null;
    if (currentUser) {
      try {
        currentProfile = await loadProfile(currentUser);
      } catch (error) {
        console.error('[SimpleWhiteboard] Could not load profile:', error);
      }
      button.textContent = currentProfile?.username ? '@' + currentProfile.username : 'Account';
      if (!modal.hidden) showSignedIn();
    } else {
      button.textContent = 'Sign in';
      if (!modal.hidden) {
        signedInPanel.hidden = true;
        modeSwitch.hidden = false;
        form.hidden = false;
        setMode('signin');
      }
    }
    window.dispatchEvent(new CustomEvent('simplewhiteboard:auth-changed', {
      detail: { user: currentUser, profile: currentProfile }
    }));
  }

  button.addEventListener('click', openModal);
  closeButton.addEventListener('click', closeModal);
  modal.addEventListener('click', event => { if (event.target === modal) closeModal(); });
  passwordVisibilityButton.addEventListener('click', () => {
    const visible = passwordInput.type === 'password';
    passwordInput.type = visible ? 'text' : 'password';
    passwordVisibilityButton.setAttribute('aria-pressed', String(visible));
    passwordVisibilityButton.setAttribute('aria-label', visible ? 'Hide password' : 'Show password');
    passwordVisibilityButton.title = visible ? 'Hide password' : 'Show password';
    passwordInput.focus();
  });
    signInMode.addEventListener('click', () => setMode('signin'));
  signUpMode.addEventListener('click', () => setMode('signup'));

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!client) {
      setFeedback('Account services are not configured. Check the Supabase connection.', 'error');
      return;
    }
    const email = emailInput.value.trim();
    const password = passwordInput.value;
    const username = usernameInput.value.trim().toLowerCase();
    if (mode === 'signup' && !/^[a-z0-9_]{3,24}$/.test(username)) {
      setFeedback('Username must be 3–24 characters and use only letters, numbers or underscores.', 'error');
      return;
    }
    submitButton.disabled = true;
    submitButton.textContent = mode === 'signup' ? 'Creating…' : 'Signing in…';
    setFeedback('');
    try {
      if (mode === 'signup') {
        const { data, error } = await client.auth.signUp({
          email,
          password,
          options: { data: { username, display_name: username } }
        });
        if (error) throw error;
        if (data.session) {
          await refreshSession(data.session);
          showSignedIn();
          setFeedback('Account created successfully.', 'success');
        } else {
          setFeedback('Account created. Check your email to confirm the address, then sign in.');
        }
      } else {
        const { data, error } = await client.auth.signInWithPassword({ email, password });
        if (error) throw error;
        await refreshSession(data.session);
        showSignedIn();
      }
    } catch (error) {
      const raw = error?.message || 'Something went wrong. Please try again.';
      const message = /duplicate key|unique constraint|profiles_username_lower_unique/i.test(raw)
        ? 'That username is already taken. Choose another one.'
        : raw;
      setFeedback(message, 'error');
    } finally {
      submitButton.disabled = false;
      submitButton.textContent = mode === 'signup' ? 'Create account' : 'Sign in';
    }
  });

  signOutButton.addEventListener('click', async () => {
    if (!client) return;
    signOutButton.disabled = true;
    try {
      const { error } = await client.auth.signOut();
      if (error) throw error;
      await refreshSession(null);
      closeModal();
    } catch (error) {
      setFeedback(error?.message || 'Could not sign out.', 'error');
    } finally {
      signOutButton.disabled = false;
    }
  });

  if (!client) {
    button.disabled = true;
    button.title = 'Supabase account services are unavailable';
    return;
  }

  client.auth.onAuthStateChange((_event, session) => {
    // Defer profile I/O outside Supabase's auth callback to avoid re-entrant
    // calls while its internal auth lock is held.
    Promise.resolve().then(() => refreshSession(session));
  });
  client.auth.getSession().then(({ data, error }) => {
    if (error) console.error('[SimpleWhiteboard] Could not restore session:', error);
    return refreshSession(data?.session || null);
  });
})();
