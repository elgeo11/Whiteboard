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
  const passwordConfirmInput = document.getElementById('accountPasswordConfirm');
  const confirmPasswordField = document.getElementById('confirmPasswordField');
  const forgotPasswordButton = document.getElementById('forgotPasswordButton');
  const resendConfirmationButton = document.getElementById('resendConfirmationButton');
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
    const recovering = mode === 'recovery';
    signInMode.hidden = recovering;
    signUpMode.hidden = recovering;
    modeSwitch.hidden = recovering;
    usernameField.hidden = !creating;
    usernameInput.required = creating;
    usernameInput.autocomplete = creating ? 'username' : 'off';
    confirmPasswordField.hidden = !creating && !recovering;
    passwordConfirmInput.required = creating || recovering;
    passwordInput.autocomplete = creating || recovering ? 'new-password' : 'current-password';
    forgotPasswordButton.hidden = creating || recovering;
    resendConfirmationButton.hidden = true;
    submitButton.textContent = creating ? 'Create account' : recovering ? 'Update password' : 'Sign in';
    intro.textContent = creating
      ? 'Choose a unique username and a secure password.'
      : recovering ? 'Choose a new password for your account.'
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

  button.addEventListener('click', () => currentUser && currentProfile?.username ? loadPublicProfile(currentProfile.username) : openModal());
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
    const passwordConfirm = passwordConfirmInput.value;
    const username = usernameInput.value.trim().toLowerCase();
    if ((mode === 'signup' || mode === 'recovery') && password.length < 8) {
      setFeedback('Your password must contain at least 8 characters.', 'error');
      return;
    }
    if ((mode === 'signup' || mode === 'recovery') && password !== passwordConfirm) {
      setFeedback('The passwords do not match.', 'error');
      return;
    }
    if (mode === 'signup' && !/^[a-z0-9_]{3,24}$/.test(username)) {
      setFeedback('Username must be 3–24 characters and use only letters, numbers or underscores.', 'error');
      return;
    }
    submitButton.disabled = true;
    submitButton.textContent = mode === 'signup' ? 'Creating…' : mode === 'recovery' ? 'Updating…' : 'Signing in…';
    setFeedback('');
    try {
      if (mode === 'recovery') {
        const { error } = await client.auth.updateUser({ password });
        if (error) throw error;
        setMode('signin');
        passwordInput.value = '';
        passwordConfirmInput.value = '';
        setFeedback('Your password has been updated. You can now sign in.', 'success');
      } else if (mode === 'signup') {
        const { data, error } = await client.auth.signUp({
          email,
          password,
          options: {
            data: { username, display_name: username },
            emailRedirectTo: window.location.origin + window.location.pathname
          }
        });
        if (error) throw error;
        if (data.session) {
          await refreshSession(data.session);
          showSignedIn();
          setFeedback('Account created successfully.', 'success');
        } else {
          setFeedback('Account created. Check your email to confirm the address, then sign in.');
          resendConfirmationButton.hidden = false;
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
      submitButton.textContent = mode === 'signup' ? 'Create account' : mode === 'recovery' ? 'Update password' : 'Sign in';
    }
  });

  forgotPasswordButton.addEventListener('click', async () => {
    if (!client) return;
    const email = emailInput.value.trim();
    if (!email) { setFeedback('Enter your email address first.', 'error'); emailInput.focus(); return; }
    forgotPasswordButton.disabled = true;
    try {
      const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin + window.location.pathname });
      if (error) throw error;
      setFeedback('If an account exists for this address, a password reset email has been sent.', 'success');
    } catch (error) { setFeedback(error.message || 'Could not send the reset email.', 'error'); }
    finally { forgotPasswordButton.disabled = false; }
  });

  resendConfirmationButton.addEventListener('click', async () => {
    if (!client) return;
    const email = emailInput.value.trim();
    if (!email) { setFeedback('Enter your email address first.', 'error'); return; }
    resendConfirmationButton.disabled = true;
    try {
      const { error } = await client.auth.resend({ type:'signup', email, options:{ emailRedirectTo:window.location.origin + window.location.pathname } });
      if (error) throw error;
      setFeedback('A new confirmation email has been sent.', 'success');
    } catch (error) { setFeedback(error.message || 'Could not resend confirmation email.', 'error'); }
    finally { resendConfirmationButton.disabled = false; }
  });

  signOutButton.addEventListener('click', async () => {
    if (!client) return;
    if (!await (window.simpleWhiteboardConfirm?.({ title:'Sign out?', message:'Are you sure you want to sign out of your account?', confirmLabel:'Sign out', danger:false }) ?? Promise.resolve(window.confirm('Are you sure you want to sign out?')))) return;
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


  // Publishing UI and public-link viewer.
  const publishButton = document.getElementById('publishBtn');
  const publishModal = document.getElementById('publishModal');
  const publishForm = document.getElementById('publishForm');
  const closePublishModal = document.getElementById('closePublishModal');
  const cancelPublish = document.getElementById('cancelPublish');
  const publishTitleInput = document.getElementById('publishTitle');
  const publishIdInput = document.getElementById('publishPublicId');
  const publishFeedback = document.getElementById('publishFeedback');
  const confirmPublish = document.getElementById('confirmPublish');
  const unpublishButton = document.getElementById('unpublishButton');
  const publishDialogTitle = document.getElementById('publishDialogTitle');
  const publishedLinkRow = document.getElementById('publishedLinkRow');
  const publishedLinkText = document.getElementById('publishedLinkText');
  const copyPublishedLink = document.getElementById('copyPublishedLink');
  const copyPublicLink = document.getElementById('copyPublicLink');
  let managedWork = null;
  let publishingInProgress = false;
  let latestPublicUrl = '';
  let viewedPublicWork = null;
  let viewedPublicDocument = null;
  let viewedPublicCreator = null;
  let publicWorkLoadSequence = 0;
  let publicCommentsLoadSequence = 0;
  let publicActionsLoadSequence = 0;
  const savePublishedModal = document.getElementById('savePublishedModal');
  const savePublishedForm = document.getElementById('savePublishedForm');
  const savedArtworkName = document.getElementById('savedArtworkName');
  const savedArtworkFolder = document.getElementById('savedArtworkFolder');
  const savePublishedFeedback = document.getElementById('savePublishedFeedback');
  const publicLikeButton = document.getElementById('publicLikeButton');
  const publicFollowButton = document.getElementById('publicFollowButton');
  const publicSaveButton = document.getElementById('publicSaveButton');
  const publicWorkDetails = document.getElementById('publicWorkDetails');
  const publicCommentForm = document.getElementById('publicCommentForm');
  const publicCommentInput = document.getElementById('publicCommentInput');
  const publicCommentStatus = document.getElementById('publicCommentStatus');
  const publicCommentList = document.getElementById('publicCommentList');
  const reportModal = document.getElementById('reportModal');
  const reportForm = document.getElementById('reportForm');
  const reportReason = document.getElementById('reportReason');
  const reportDetails = document.getElementById('reportDetails');
  const reportFeedback = document.getElementById('reportFeedback');


  function publishMessage(message, kind = '') {
    publishFeedback.textContent = message;
    publishFeedback.className = 'publish-feedback' + (kind ? ' ' + kind : '');
  }

  function slugify(value) {
    return String(value || '').toLowerCase().trim()
      .replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '')
      .replace(/-{2,}/g, '-').slice(0, 40);
  }

  function makePublicId(title) {
    const base = slugify(title) || 'whiteboard';
    const suffix = Math.random().toString(36).slice(2, 7);
    return (base.slice(0, 41) + '-' + suffix).slice(0, 48);
  }

  function publicUrl(publicId) {
    const url = new URL(window.location.href);
    url.search = '';
    url.hash = '';
    url.searchParams.set('work', publicId);
    return url.toString();
  }

  async function copyText(value) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(value);
      } else {
        const input = document.createElement('textarea');
        input.value = value;
        input.style.position = 'fixed';
        input.style.opacity = '0';
        document.body.appendChild(input);
        input.select();
        const copied = document.execCommand('copy');
        input.remove();
        if (!copied) throw new Error('Clipboard access is unavailable.');
      }
      return true;
    } catch (error) {
      console.error('[SimpleWhiteboard] Copy failed:', error);
      return false;
    }
  }

  function mappingKey(userId, projectId) {
    return 'simplewhiteboard-published:' + userId + ':' + projectId;
  }

  function getMappedWorkId(projectId) {
    try { return localStorage.getItem(mappingKey(currentUser.id, projectId)); }
    catch (_) { return null; }
  }

  function setMappedWorkId(projectId, workId) {
    try { localStorage.setItem(mappingKey(currentUser.id, projectId), workId); }
    catch (error) { console.warn('[SimpleWhiteboard] Could not store local publishing link:', error); }
  }

  async function findPublicIdConflict(publicId, ownWorkId) {
    const { data: work, error: workError } = await client.from('works')
      .select('id').eq('public_id', publicId).maybeSingle();
    if (workError) throw workError;
    if (work && work.id !== ownWorkId) return true;
    const { data: alias, error: aliasError } = await client.from('work_id_aliases')
      .select('id, work_id').eq('old_public_id', publicId).maybeSingle();
    if (aliasError) throw aliasError;
    return Boolean(alias);
  }

  async function openPublishDialog() {
    if (!client || !currentUser) {
      publishMessage('Sign in before publishing your work.', 'error');
      button.click();
      return;
    }
    const editor = window.simpleWhiteboardEditor;
    const projectId = editor?.getProjectId();
    if (!projectId) {
      publishModal.hidden = false;
      publishForm.hidden = false;
      publishTitleInput.disabled = true;
      publishIdInput.disabled = true;
      publishDialogTitle.textContent = 'Save your work first';
      confirmPublish.hidden = true;
      unpublishButton.hidden = true;
      publishMessage('Save this drawing to your Library first, then publish it.', 'error');
      return;
    }

    publishModal.hidden = false;
    publishForm.hidden = false;
    publishTitleInput.disabled = false;
    publishIdInput.disabled = false;
    publishDialogTitle.textContent = 'Publish your work';
    confirmPublish.hidden = false;
    confirmPublish.disabled = false;
    confirmPublish.textContent = 'Publish';
    unpublishButton.hidden = true;
    publishedLinkRow.hidden = true;
    publishMessage('');
    const title = editor.getProjectName();
    publishTitleInput.value = title === 'Untitled' ? '' : title;
    managedWork = null;

    try {
      const mappedId = getMappedWorkId(projectId);
      if (mappedId) {
        const { data, error } = await client.from('works')
          .select('id, title, public_id, status, published_at')
          .eq('id', mappedId).eq('owner_id', currentUser.id).maybeSingle();
        if (error) throw error;
        managedWork = data;
      }
      if (managedWork) {
        publishTitleInput.value = managedWork.title;
        publishIdInput.value = managedWork.public_id;
        publishDialogTitle.textContent = managedWork.status === 'published' ? 'Manage published work' : 'Publish your work';
        confirmPublish.textContent = managedWork.status === 'published' ? 'Republish changes' : 'Publish';
        unpublishButton.hidden = managedWork.status !== 'published';
        if (managedWork.status === 'published') {
          latestPublicUrl = publicUrl(managedWork.public_id);
          publishedLinkText.textContent = latestPublicUrl;
          publishedLinkRow.hidden = false;
          publishMessage('This work is public. Changes to your local drawing are not published until you republish.', 'success');
        }
      } else {
        publishIdInput.value = makePublicId(title);
      }
    } catch (error) {
      publishMessage(error.message || 'Could not load publishing details.', 'error');
    }
    publishTitleInput.focus();
  }

  async function publishCurrentWork(event) {
    event.preventDefault();
    if (publishingInProgress) return;
    if (!client || !currentUser) {
      publishMessage('Sign in before publishing your work.', 'error');
      return;
    }
    const editor = window.simpleWhiteboardEditor;
    const projectId = editor?.getProjectId();
    if (!projectId) {
      publishMessage('Save this drawing to your Library first.', 'error');
      return;
    }
    const title = publishTitleInput.value.trim();
    const publicId = publishIdInput.value.trim().toLowerCase();
    if (!title || title.length > 80) {
      publishMessage('Enter a title between 1 and 80 characters.', 'error');
      return;
    }
    if (!/^[a-z0-9]+([_-][a-z0-9]+)*$/.test(publicId) || publicId.length < 3 || publicId.length > 48) {
      publishMessage('Use 3–48 characters: letters, numbers, hyphens or underscores.', 'error');
      return;
    }

    publishingInProgress = true;
    confirmPublish.disabled = true;
    unpublishButton.disabled = true;
    confirmPublish.textContent = managedWork?.status === 'published' ? 'Publishing update…' : 'Publishing…';
    publishMessage('Preparing your drawing…');
    let workId = managedWork?.id || null;
    let createdWork = false;
    let versionId = null;
    let documentPath = null;
    let previewPath = null;
    let uploadedDocument = false;
    let uploadedPreview = false;
    let insertedVersion = false;
    try {
      const conflict = await findPublicIdConflict(publicId, workId);
      if (conflict && (!managedWork || publicId !== managedWork.public_id)) {
        throw new Error('That public ID is already in use. Choose another one.');
      }

      if (!workId) {
        const { data, error } = await client.from('works').insert({
          owner_id: currentUser.id,
          title,
          public_id: publicId,
          status: 'draft'
        }).select('id, title, public_id, status').single();
        if (error) throw error;
        workId = data.id;
        managedWork = data;
        createdWork = true;
      }

      const documentData = editor.getDocument();
      const previewDataUrl = editor.getPreviewDataUrl();
      const documentBlob = new Blob([JSON.stringify(documentData)], { type: 'application/json' });
      const previewBlob = await (await fetch(previewDataUrl)).blob();
      if (documentBlob.size > 10 * 1024 * 1024) throw new Error('This drawing is too large to publish (maximum 10 MB).');
      if (previewBlob.size > 2 * 1024 * 1024) throw new Error('The preview image is too large to publish (maximum 2 MB).');

      const { data: previousVersions, error: versionsError } = await client.from('work_versions')
        .select('version_number').eq('work_id', workId)
        .order('version_number', { ascending: false }).limit(1);
      if (versionsError) throw versionsError;
      const versionNumber = (previousVersions?.[0]?.version_number || 0) + 1;
      versionId = crypto.randomUUID();
      const basePath = currentUser.id + '/' + workId + '/' + versionId;
      documentPath = basePath + '/document.json';
      previewPath = basePath + '/preview.png';

      publishMessage('Uploading the editable drawing and preview…');
      const { error: documentUploadError } = await client.storage.from('work-documents')
        .upload(documentPath, documentBlob, { contentType: 'application/json', cacheControl: '3600', upsert: false });
      if (documentUploadError) throw documentUploadError;
      uploadedDocument = true;
      const { error: previewUploadError } = await client.storage.from('work-previews')
        .upload(previewPath, previewBlob, { contentType: 'image/png', cacheControl: '3600', upsert: false });
      if (previewUploadError) throw previewUploadError;
      uploadedPreview = true;

      const { error: versionError } = await client.from('work_versions').insert({
        id: versionId,
        work_id: workId,
        version_number: versionNumber,
        document_path: documentPath,
        preview_path: previewPath,
        document_format_version: documentData.formatVersion,
        created_by: currentUser.id
      });
      if (versionError) throw versionError;
      insertedVersion = true;

      const previousPublicId = managedWork?.public_id;
      if (previousPublicId && previousPublicId !== publicId) {
        const { error: aliasError } = await client.from('work_id_aliases').insert({
          work_id: workId,
          old_public_id: previousPublicId
        });
        if (aliasError) throw aliasError;
      }

      const now = new Date().toISOString();
      const { data: updatedWork, error: updateError } = await client.from('works').update({
        title,
        public_id: publicId,
        status: 'published',
        published_version_id: versionId,
        published_at: now
      }).eq('id', workId).eq('owner_id', currentUser.id)
        .select('id, title, public_id, status, published_at').maybeSingle();
      if (updateError) throw updateError;
      if (!updatedWork) throw new Error('Publishing could not be completed because this work is no longer available to your account.');

      managedWork = updatedWork;
      setMappedWorkId(projectId, workId);
      latestPublicUrl = publicUrl(publicId);
      publishedLinkText.textContent = latestPublicUrl;
      publishedLinkRow.hidden = false;
      publishDialogTitle.textContent = 'Your work is published';
      confirmPublish.textContent = 'Republish changes';
      unpublishButton.hidden = false;
      publishMessage('Published successfully. Your public link is ready to share.', 'success');
    } catch (error) {
      if (createdWork && workId) {
        // A failed first publication must not leave a stale managedWork pointer.
        await client.from('works').delete().eq('id', workId);
        if (managedWork?.id === workId) managedWork = null;
      }
      // Existing work versions are append-only under the current RLS policy.
      // Keep their uploaded objects together if the final publish update fails.
      if ((!insertedVersion || createdWork) && uploadedPreview && previewPath) {
        await client.storage.from('work-previews').remove([previewPath]);
      }
      if ((!insertedVersion || createdWork) && uploadedDocument && documentPath) {
        await client.storage.from('work-documents').remove([documentPath]);
      }
      publishMessage(error.message || 'Could not publish this work.', 'error');
    } finally {
      publishingInProgress = false;
      confirmPublish.disabled = false;
      unpublishButton.disabled = false;
      if (managedWork?.status === 'published') confirmPublish.textContent = 'Republish changes';
      else confirmPublish.textContent = 'Publish';
    }
  }

  async function unpublishCurrentWork() {
    if (!managedWork || !currentUser || managedWork.status !== 'published') return;
    if (!window.confirm('Unpublish this work? Its public link will stop displaying it.')) return;
    unpublishButton.disabled = true;
    try {
      const { error } = await client.from('works').update({
        status: 'unpublished',
        published_version_id: null,
        published_at: null
      }).eq('id', managedWork.id).eq('owner_id', currentUser.id);
      if (error) throw error;
      managedWork.status = 'unpublished';
      unpublishButton.hidden = true;
      confirmPublish.textContent = 'Publish again';
      publishMessage('Your work is now unpublished. You can publish it again at any time.', 'success');
    } catch (error) {
      publishMessage(error.message || 'Could not unpublish this work.', 'error');
    } finally {
      unpublishButton.disabled = false;
    }
  }

  async function resolvePublicWork(publicId) {
    const { data: directWork, error: directError } = await client.from('works')
      .select('id, title, public_id, owner_id, published_version_id, published_at')
      .eq('public_id', publicId).eq('status', 'published').maybeSingle();
    if (directError) throw directError;
    if (directWork) return directWork;

    const { data: alias, error: aliasError } = await client.from('work_id_aliases')
      .select('work_id').eq('old_public_id', publicId).maybeSingle();
    if (aliasError) throw aliasError;
    if (!alias) return null;
    const { data: aliasedWork, error: workError } = await client.from('works')
      .select('id, title, public_id, owner_id, published_version_id, published_at')
      .eq('id', alias.work_id).eq('status', 'published').maybeSingle();
    if (workError) throw workError;
    if (aliasedWork) {
      const url = new URL(window.location.href);
      url.searchParams.set('work', aliasedWork.public_id);
      history.replaceState(null, '', url);
    }
    return aliasedWork;
  }

  async function loadPublicWork() {
    const requestedId = new URL(window.location.href).searchParams.get('work');
    if (!requestedId) return;
    const requestSequence = ++publicWorkLoadSequence;
    viewedPublicWork = null;
    viewedPublicDocument = null;
    viewedPublicCreator = null;
    publicWorkDetails.hidden = true;
    publicWorkDetails.setAttribute('aria-busy', 'true');
    document.getElementById('publicWorkTitle').textContent = 'Loading public work…';
    document.getElementById('publicWorkAuthor').textContent = '';
    document.getElementById('copyPublicLink').textContent = 'Share';
    document.getElementById('copyPublicLink').hidden = false;
    publicCommentList.replaceChildren();
    publicCommentStatus.textContent = '';
    document.body.classList.add('public-view');
    document.getElementById('homeView').hidden = true;
    document.getElementById('homeTab').hidden = true;
    document.getElementById('drawingToolbar').hidden = true;
    document.getElementById('editorActions').hidden = true;
    document.getElementById('canvasTab').hidden = true;
    document.getElementById('libraryTab').hidden = true;
    document.getElementById('publicWorkBar').hidden = false;
    document.getElementById('publicWorkTitle').textContent = 'Loading public work…';
    document.getElementById('publicWorkAuthor').textContent = '';
    document.getElementById('copyPublicLink').textContent = 'Share';
    document.getElementById('publicBackToExplore').disabled = false;
    try {
      if (!client) throw new Error('Public work services are temporarily unavailable.');
      const work = await resolvePublicWork(requestedId);
      if (requestSequence !== publicWorkLoadSequence) return;
      if (!work) throw new Error('This public work could not be found. It may have been unpublished or the link may be incorrect.');
      if (!work.published_version_id) throw new Error('This work does not have a published version.');
      const { data: version, error: versionError } = await client.from('work_versions')
        .select('document_path, document_format_version').eq('id', work.published_version_id).maybeSingle();
      if (versionError) throw versionError;
      if (!version) throw new Error('The published version is unavailable.');
      const { data: file, error: downloadError } = await client.storage.from('work-documents').download(version.document_path);
      if (downloadError) throw downloadError;
      const rawDocument = JSON.parse(await file.text());
      if (requestSequence !== publicWorkLoadSequence) return;
      const normalized = window.SimpleWhiteboardDocument.normalize(rawDocument, null, 1600, 900);
      const { data: profile } = await client.from('profiles')
        .select('id, username, display_name').eq('id', work.owner_id).maybeSingle();
      if (requestSequence !== publicWorkLoadSequence) return;
      viewedPublicWork = work;
      viewedPublicDocument = normalized.document;
      viewedPublicCreator = profile || null;
      await window.simpleWhiteboardEditor.showPublicWork(
        normalized.document, work.title, profile?.username || profile?.display_name || ''
      );
      latestPublicUrl = publicUrl(work.public_id);
      const authorLink = document.getElementById('publicWorkAuthor');
      authorLink.textContent = profile?.username ? '@' + profile.username : (profile?.display_name || 'Creator');
      authorLink.href = profile?.username ? profileUrl(profile.username) : '#';
      document.getElementById('publicWorkDetailTitle').textContent = work.title || 'Untitled artwork';
      document.getElementById('publicWorkPublishedDate').textContent = work.published_at ? 'Published ' + new Date(work.published_at).toLocaleDateString() : '';
      publicWorkDetails.hidden = false;
      await refreshPublicArtworkActions();
      if (requestSequence !== publicWorkLoadSequence) return;
      await loadPublicComments();
      if (requestSequence !== publicWorkLoadSequence) return;
      publicWorkDetails.setAttribute('aria-busy', 'false');
      copyPublicLink.onclick = async () => {
        const copied = await copyText(latestPublicUrl);
        copyPublicLink.textContent = copied ? 'Link copied' : 'Copy failed';
      };
    } catch (error) {
      if (requestSequence !== publicWorkLoadSequence) return;
      viewedPublicWork = null;
      viewedPublicDocument = null;
      viewedPublicCreator = null;
      publicWorkDetails.hidden = true;
      publicWorkDetails.setAttribute('aria-busy', 'false');
      document.getElementById('publicWorkTitle').textContent = 'Unable to display this work';
      document.getElementById('publicWorkAuthor').textContent = error.message || 'Please check the link and try again.';
      document.getElementById('copyPublicLink').hidden = true;
      console.error('[SimpleWhiteboard] Public work loading failed:', error);
    }
  }


  function setSavePublishedFeedback(message, kind = '') {
    savePublishedFeedback.textContent = message;
    savePublishedFeedback.className = 'account-feedback' + (kind ? ' ' + kind : '');
  }

  async function openSavePublishedDialog() {
    if (!currentUser) { openModal(); setFeedback('Sign in to save published artwork to your Library.'); return; }
    if (!viewedPublicWork || !viewedPublicDocument) return;
    savedArtworkName.value = viewedPublicWork.title || 'Saved artwork';
    setSavePublishedFeedback('');
    try {
      const folders = await window.simpleWhiteboardEditor.getLibraryFolders();
      const savedFolder = folders.find(folder => folder.name === 'Saved Published Artworks');
      let targetFolder = savedFolder;
      if (!targetFolder) {
        targetFolder = await createSavedArtworkFolder();
      }
      savedArtworkFolder.replaceChildren();
      folders.concat(targetFolder && !folders.some(f => f.id === targetFolder.id) ? [targetFolder] : [])
        .sort((a,b) => a.name.localeCompare(b.name)).forEach(folder => {
          const option = document.createElement('option');
          option.value = folder.id;
          option.textContent = folder.name;
          savedArtworkFolder.appendChild(option);
        });
      if (targetFolder) savedArtworkFolder.value = targetFolder.id;
      savePublishedModal.hidden = false;
      savedArtworkName.focus();
      savedArtworkName.select();
    } catch (error) {
      setSavePublishedFeedback(error.message || 'Could not load your Library folders.', 'error');
      savePublishedModal.hidden = false;
    }
  }

  async function createSavedArtworkFolder() {
    const folders = await window.simpleWhiteboardEditor.getLibraryFolders();
    const existing = folders.find(folder => folder.name === 'Saved Published Artworks');
    if (existing) return existing;
    // Create the dedicated folder through the editor's Library API.
    return window.simpleWhiteboardEditor.createLibraryFolder('Saved Published Artworks');
  }

  async function savePublishedArtwork() {
    if (!currentUser || !viewedPublicWork || !viewedPublicDocument) throw new Error('Sign in to save this artwork.');
    const workAtSave = viewedPublicWork;
    const userAtSave = currentUser;
    const result = await window.simpleWhiteboardEditor.savePublishedCopy(
      viewedPublicDocument, savedArtworkName.value, savedArtworkFolder.value,
      { workId: workAtSave.id, publicId: workAtSave.public_id, username: viewedPublicCreator?.username, title: workAtSave.title }
    );
    // The local copy is the primary operation. A cloud counter failure must not
    // make a successful copy appear to have failed and invite duplicate saves.
    let counterUpdated = true;
    try {
      const { data: existingSave, error: saveReadError } = await client.from('work_saves').select('work_id')
        .eq('user_id', userAtSave.id).eq('work_id', workAtSave.id).maybeSingle();
      if (saveReadError) throw saveReadError;
      if (!existingSave) {
        const { error: saveInsertError } = await client.from('work_saves').insert({ user_id: userAtSave.id, work_id: workAtSave.id });
        if (saveInsertError) throw saveInsertError;
      }
    } catch (error) {
      counterUpdated = false;
      console.warn('[SimpleWhiteboard] Copy saved locally, but save count could not be updated:', error);
    }
    setSavePublishedFeedback(counterUpdated
      ? 'Saved to "' + result.folderName + '" as "' + result.projectName + '".'
      : 'Your copy was saved to the Library, but the public save count could not be updated.', 'success');
    publicSaveButton.textContent = 'Saved to Library';
    publicSaveButton.classList.add('primary');
    window.dispatchEvent(new CustomEvent('simplewhiteboard:library-updated'));
  }

  async function refreshPublicArtworkActions() {
    if (!viewedPublicWork) return;
    const workId = viewedPublicWork.id;
    const userId = currentUser?.id || null;
    const requestSequence = ++publicActionsLoadSequence;
    const results = await Promise.allSettled([
      client.from('work_likes').select('*', { count:'exact', head:true }).eq('work_id', workId),
      userId ? client.from('work_likes').select('work_id').eq('work_id',workId).eq('user_id',userId).maybeSingle() : Promise.resolve({data:null}),
      userId ? client.from('work_saves').select('work_id').eq('work_id',workId).eq('user_id',userId).maybeSingle() : Promise.resolve({data:null}),
      client.rpc('get_work_save_count', { target_work_id: workId })
    ]);
    if (requestSequence !== publicActionsLoadSequence || viewedPublicWork?.id !== workId || (currentUser?.id || null) !== userId) return;
    results.forEach((result, index) => { if (result.status === 'rejected' || result.value?.error) console.warn('[SimpleWhiteboard] Public engagement data unavailable:', index, result.status === 'rejected' ? result.reason : result.value.error); });
    const likeCount = results[0].status === 'fulfilled' ? results[0].value.count : 0;
    const ownLike = results[1].status === 'fulfilled' ? results[1].value : {data:null};
    const ownSave = results[2].status === 'fulfilled' ? results[2].value : {data:null};
    const saves = results[3].status === 'fulfilled' && !results[3].value.error ? results[3].value.data : 0;
    const liked = Boolean(ownLike.data);
    const isOwnWork = Boolean(currentUser && viewedPublicCreator?.id === currentUser.id);
    publicFollowButton.hidden = isOwnWork;
    let following = false;
    if (currentUser && viewedPublicCreator?.id && !isOwnWork) {
      try {
        const { data: followRow, error } = await client.from('profile_follows').select('followed_id')
          .eq('follower_id',userId).eq('followed_id',viewedPublicCreator.id).maybeSingle();
        if (error) throw error;
        following = Boolean(followRow);
      } catch (error) { console.warn('[SimpleWhiteboard] Could not load creator follow state:', error); }
    }
    if (requestSequence !== publicActionsLoadSequence || viewedPublicWork?.id !== workId || (currentUser?.id || null) !== userId) return;
    publicFollowButton.textContent = following ? 'Following' : 'Follow creator';
    publicFollowButton.classList.toggle('primary', !following);
    publicLikeButton.textContent = (liked ? '♥ Liked' : '♡ Like') + ' · ' + (likeCount || 0);
    publicLikeButton.classList.toggle('primary', liked);
    document.getElementById('publicWorkLikes').textContent = likeCount || 0;
    document.getElementById('publicWorkSaves').textContent = saves ?? 0;
    publicSaveButton.textContent = ownSave.data ? 'Save another copy' : 'Save to Library';
  }

  function restoreMainNavigation() {
    document.body.classList.remove('public-view', 'public-profile');
    ['homeTab', 'canvasTab', 'libraryTab', 'exploreTab'].forEach(id => { document.getElementById(id).hidden = false; });
    document.getElementById('drawingToolbar').hidden = false;
    document.getElementById('editorActions').hidden = false;
  }

  document.getElementById('publicBackToExplore').addEventListener('click', () => {
    const url = new URL(window.location.href);
    url.search = '';
    url.hash = '';
    history.pushState(null, '', url);
    publicWorkLoadSequence++;
    viewedPublicWork = null;
    viewedPublicDocument = null;
    viewedPublicCreator = null;
    restoreMainNavigation();
    window.simpleWhiteboardEditor?.clearPublicWork();
    document.getElementById('publicWorkBar').hidden = true;
    publicWorkDetails.hidden = true;
    document.title = 'SimpleWhiteboard';
    document.getElementById('exploreTab').click();
  });

  publicFollowButton.addEventListener('click', async () => {
    if (!currentUser) { openModal(); return; }
    const userAtClick = currentUser;
    const creatorAtClick = viewedPublicCreator;
    if (!creatorAtClick?.id || creatorAtClick.id === userAtClick.id) return;
    publicFollowButton.disabled = true;
    try {
      const { data: existing, error: readError } = await client.from('profile_follows').select('followed_id')
        .eq('follower_id',userAtClick.id).eq('followed_id',creatorAtClick.id).maybeSingle();
      if (readError) throw readError;
      if (currentUser?.id !== userAtClick.id || viewedPublicCreator?.id !== creatorAtClick.id) return;
      const result = existing
        ? await client.from('profile_follows').delete().eq('follower_id',userAtClick.id).eq('followed_id',creatorAtClick.id)
        : await client.from('profile_follows').insert({ follower_id:userAtClick.id, followed_id:creatorAtClick.id });
      if (result.error) throw result.error;
      if (currentUser?.id !== userAtClick.id || viewedPublicCreator?.id !== creatorAtClick.id) return;
      publicFollowButton.textContent = existing ? 'Follow creator' : 'Following';
      publicFollowButton.classList.toggle('primary', Boolean(existing));
    } catch (error) {
      if (viewedPublicCreator?.id === creatorAtClick.id) publicCommentStatus.textContent = error.message || 'Could not update follow status.';
    } finally { publicFollowButton.disabled = false; }
  });

  publicLikeButton.addEventListener('click', async () => {
    if (!currentUser) { openModal(); return; }
    const workAtClick = viewedPublicWork;
    const userAtClick = currentUser;
    if (!workAtClick) return;
    publicLikeButton.disabled = true;
    try {
      const { data: existing, error: readError } = await client.from('work_likes').select('work_id')
        .eq('work_id',workAtClick.id).eq('user_id',userAtClick.id).maybeSingle();
      if (readError) throw readError;
      if (viewedPublicWork?.id !== workAtClick.id || currentUser?.id !== userAtClick.id) return;
      const result = existing
        ? await client.from('work_likes').delete().eq('work_id',workAtClick.id).eq('user_id',userAtClick.id)
        : await client.from('work_likes').insert({ work_id:workAtClick.id, user_id:userAtClick.id });
      if (result.error) throw result.error;
      if (viewedPublicWork?.id === workAtClick.id && currentUser?.id === userAtClick.id) await refreshPublicArtworkActions();
    } catch (error) {
      if (viewedPublicWork?.id === workAtClick.id) publicCommentStatus.textContent = error.message || 'Could not update like.';
    } finally { publicLikeButton.disabled = false; }
  });
  publicSaveButton.addEventListener('click', openSavePublishedDialog);
  document.getElementById('cancelSavePublished').addEventListener('click', () => { savePublishedModal.hidden = true; });
  savePublishedModal.addEventListener('click', event => { if (event.target === savePublishedModal) savePublishedModal.hidden = true; });
  savePublishedForm.addEventListener('submit', async event => {
    event.preventDefault();
    const submit = savePublishedForm.querySelector('[type="submit"]');
    submit.disabled = true;
    try {
      await savePublishedArtwork();
      await refreshPublicArtworkActions();
    } catch (error) { setSavePublishedFeedback(error.message || 'Could not save artwork.', 'error'); }
    finally { submit.disabled = false; }
  });

  async function loadPublicComments() {
    if (!viewedPublicWork) return;
    publicCommentList.replaceChildren();
    publicCommentStatus.textContent = 'Loading comments…';
    const workId = viewedPublicWork.id;
    const requestSequence = ++publicCommentsLoadSequence;
    const { data, error } = await client.from('work_comments')
      .select('id, user_id, body, created_at').eq('work_id', workId)
      .order('created_at', { ascending:false }).limit(50);
    if (requestSequence !== publicCommentsLoadSequence || viewedPublicWork?.id !== workId) return;
    if (error) { publicCommentStatus.textContent = 'Comments are temporarily unavailable.'; console.error('[SimpleWhiteboard] Comment loading failed:', error); return; }
    const ids = [...new Set((data || []).map(comment => comment.user_id))];
    const { data: profiles } = ids.length ? await client.from('profiles').select('id, username, display_name').in('id',ids) : {data:[]};
    if (requestSequence !== publicCommentsLoadSequence || viewedPublicWork?.id !== workId) return;
    const byId = new Map((profiles || []).map(profile => [profile.id,profile]));
    (data || []).forEach(comment => {
      const profile = byId.get(comment.user_id);
      const item = document.createElement('article'); item.className = 'public-comment';
      const author = document.createElement('a'); author.textContent = profile?.username ? '@' + profile.username : (profile?.display_name || 'Creator');
      if (profile?.username) author.href = profileUrl(profile.username);
      const body = document.createElement('p'); body.textContent = comment.body;
      const date = document.createElement('small'); date.textContent = new Date(comment.created_at).toLocaleString();
      item.append(author,body,date);
      if (currentUser && currentUser.id === comment.user_id) {
        const remove = document.createElement('button');
        remove.type = 'button'; remove.className = 'text-button'; remove.textContent = 'Delete';
        remove.addEventListener('click', async () => {
          const userId = currentUser?.id;
          if (!userId) { openModal(); return; }
          if (!await (window.simpleWhiteboardConfirm?.({ title:'Delete comment?', message:'Are you sure you want to delete this comment? This cannot be undone.', confirmLabel:'Delete' }) ?? Promise.resolve(window.confirm('Delete this comment?')))) return;
          remove.disabled = true;
          try {
            const { error } = await client.from('work_comments').delete().eq('id',comment.id).eq('user_id',userId);
            if (error) throw error;
            if (viewedPublicWork?.id === workId) await loadPublicComments();
          } catch (error) {
            if (viewedPublicWork?.id === workId) publicCommentStatus.textContent = error.message || 'Could not delete comment.';
            remove.disabled = false;
          }
        });
        item.appendChild(remove);
      }
      publicCommentList.appendChild(item);
    });
    publicCommentStatus.textContent = data?.length ? '' : 'No comments yet. Start the conversation.';
  }

  publicCommentForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (!viewedPublicWork) return;
    if (!currentUser) { openModal(); setFeedback('Sign in to join the discussion.'); return; }
    const body = publicCommentInput.value.trim();
    if (!body || body.length > 1000) return;
    const submit = publicCommentForm.querySelector('button[type="submit"]');
    const workId = viewedPublicWork.id;
    const userId = currentUser.id;
    submit.disabled = true;
    try {
      const { error } = await client.from('work_comments').insert({ work_id:workId, user_id:userId, body });
      if (error) throw error;
      publicCommentInput.value = '';
      if (viewedPublicWork?.id === workId) await loadPublicComments();
    } catch (error) { publicCommentStatus.textContent = error.message || 'Could not post comment.'; }
    finally { submit.disabled = false; }
  });

  document.getElementById('reportPublicWork').addEventListener('click', () => {
    if (!currentUser) { openModal(); setFeedback('Sign in to report this artwork.'); return; }
    if (!viewedPublicWork) return;
    reportDetails.value = '';
    reportReason.value = 'inappropriate';
    reportFeedback.textContent = '';
    reportFeedback.className = 'account-feedback';
    reportModal.hidden = false;
  });
  reportForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (!currentUser || !viewedPublicWork) return;
    const submit = reportForm.querySelector('button[type="submit"]');
    const workId = viewedPublicWork.id;
    submit.disabled = true;
    try {
      const { error } = await client.from('reports').insert({ reporter_id:currentUser.id, work_id:workId, reason:reportReason.value, details:reportDetails.value.trim().slice(0,1000) });
      if (error) throw error;
      reportFeedback.textContent = 'Thank you. Your report has been submitted.';
      reportFeedback.className = 'account-feedback success';
      window.setTimeout(() => { reportModal.hidden = true; }, 900);
    } catch (error) {
      reportFeedback.textContent = error.message || 'Could not submit your report.';
      reportFeedback.className = 'account-feedback error';
    } finally { submit.disabled = false; }
  });
  document.getElementById('closeReportModal').addEventListener('click', () => { reportModal.hidden = true; });
  document.getElementById('cancelReport').addEventListener('click', () => { reportModal.hidden = true; });
  reportModal.addEventListener('click', event => { if (event.target === reportModal) reportModal.hidden = true; });

  publishButton.addEventListener('click', openPublishDialog);
  publishForm.addEventListener('submit', publishCurrentWork);
  closePublishModal.addEventListener('click', () => { publishModal.hidden = true; });
  cancelPublish.addEventListener('click', () => { publishModal.hidden = true; });
  publishModal.addEventListener('click', event => { if (event.target === publishModal) publishModal.hidden = true; });
  unpublishButton.addEventListener('click', unpublishCurrentWork);
  copyPublishedLink.addEventListener('click', async () => {
    const copied = await copyText(latestPublicUrl);
    publishMessage(copied ? 'Link copied to clipboard.' : 'Could not copy the link. You can select and copy it manually.', copied ? 'success' : 'error');
  });

  loadPublicWork();


  // Public Explore discovery: only currently published work is queried.
  const exploreGrid = document.getElementById('exploreGrid');
  const exploreStatus = document.getElementById('exploreStatus');
  const exploreSearch = document.getElementById('exploreSearch');
  const exploreMore = document.getElementById('exploreMore');
  const refreshExplore = document.getElementById('refreshExplore');
  let exploreRows = [];
  const EXPLORE_SEARCH_STORAGE_KEY = 'simplewhiteboard-explore-search';
  try { exploreSearch.value = sessionStorage.getItem(EXPLORE_SEARCH_STORAGE_KEY) || ''; }
  catch (error) { console.warn('[SimpleWhiteboard] Could not restore Explore search:', error); }
  let exploreOffset = 0;
  let exploreHasMore = true;
  let exploreLoading = false;
  const EXPLORE_PAGE_SIZE = 24;

  function setExploreStatus(message) {
    exploreStatus.textContent = message;
  }

  function renderExploreCards() {
    const query = exploreSearch.value.trim().toLowerCase();
    const filtered = exploreRows.filter(row =>
      (row.title || '').toLowerCase().includes(query) ||
      (row.public_id || '').toLowerCase().includes(query) ||
      (row.username || '').toLowerCase().includes(query) ||
      (row.display_name || '').toLowerCase().includes(query)
    );
    exploreGrid.replaceChildren();
    filtered.forEach(row => {
      const card = document.createElement('article');
      card.className = 'explore-card';
      const workLink = document.createElement('a');
      workLink.className = 'explore-work-link';
      workLink.href = publicUrl(row.public_id);
      workLink.setAttribute('aria-label', 'Open ' + row.title);
      const preview = document.createElement('div');
      preview.className = 'explore-preview';
      if (row.previewUrl) {
        const image = document.createElement('img');
        image.src = row.previewUrl;
        image.alt = '';
        image.loading = 'lazy';
        preview.appendChild(image);
      } else {
        const placeholder = document.createElement('span');
        placeholder.textContent = 'Whiteboard';
        preview.appendChild(placeholder);
      }
      const meta = document.createElement('div');
      meta.className = 'explore-card-meta';
      const title = document.createElement('strong');
      title.textContent = row.title || 'Untitled work';
      const creator = row.username ? document.createElement('a') : document.createElement('span');
      creator.textContent = row.username ? '@' + row.username : (row.display_name || 'Community creator');
      if (row.username) {
        creator.className = 'explore-creator-link';
        creator.href = profileUrl(row.username);
        creator.addEventListener('click', event => event.stopPropagation());
      }
      const date = document.createElement('small');
      date.textContent = row.published_at ? 'Published ' + new Date(row.published_at).toLocaleDateString() : 'Public work';
      meta.append(title, date);
      workLink.append(preview, meta);
      card.append(workLink, creator);
      exploreGrid.appendChild(card);
    });
    if (!filtered.length) {
      setExploreStatus(query ? 'No public work matches your search.' : (exploreRows.length ? 'No public work to display.' : 'No public work has been published yet.'));
    } else {
      setExploreStatus(query ? filtered.length + ' matching public works' : 'Showing ' + exploreRows.length + ' public works');
    }
    exploreMore.hidden = !exploreHasMore || Boolean(query);
  }

  async function loadExplore(reset = false) {
    if (!client || exploreLoading) return;
    if (reset) {
      exploreOffset = 0;
      exploreRows.forEach(row => { if (row.previewUrl) URL.revokeObjectURL(row.previewUrl); });
      exploreRows = [];
      exploreHasMore = true;
      exploreGrid.replaceChildren();
    }
    if (!exploreHasMore) return;
    exploreLoading = true;
    refreshExplore.disabled = true;
    exploreMore.disabled = true;
    setExploreStatus('Loading public work…');
    try {
      const { data: works, error } = await client.from('works')
        .select('id, title, public_id, owner_id, published_version_id, published_at')
        .eq('status', 'published')
        .not('published_version_id', 'is', null)
        .order('published_at', { ascending: false })
        .range(exploreOffset, exploreOffset + EXPLORE_PAGE_SIZE - 1);
      if (error) throw error;
      const page = works || [];
      exploreOffset += page.length;
      exploreHasMore = page.length === EXPLORE_PAGE_SIZE;
      const ownerIds = [...new Set(page.map(item => item.owner_id))];
      const { data: profiles, error: profileError } = ownerIds.length
        ? await client.from('profiles').select('id, username, display_name').in('id', ownerIds)
        : { data: [], error: null };
      if (profileError) throw profileError;
      const profileMap = new Map((profiles || []).map(profile => [profile.id, profile]));
      const hydrated = await Promise.all(page.map(async work => {
        const profile = profileMap.get(work.owner_id);
        const row = { ...work, username: profile?.username || '', display_name: profile?.display_name || '', previewUrl: '' };
        const { data: version, error: versionError } = await client.from('work_versions')
          .select('preview_path').eq('id', work.published_version_id).maybeSingle();
        if (!versionError && version?.preview_path) {
          const { data: preview } = await client.storage.from('work-previews').download(version.preview_path);
          if (preview) row.previewUrl = URL.createObjectURL(preview);
        }
        return row;
      }));
      exploreRows = exploreRows.concat(hydrated);
      renderExploreCards();
    } catch (error) {
      setExploreStatus(error.message || 'Could not load Explore right now.');
      console.error('[SimpleWhiteboard] Explore loading failed:', error);
    } finally {
      exploreLoading = false;
      refreshExplore.disabled = false;
      exploreMore.disabled = false;
    }
  }

  exploreSearch.addEventListener('input', () => {
    try { sessionStorage.setItem(EXPLORE_SEARCH_STORAGE_KEY, exploreSearch.value); }
    catch (error) { console.warn('[SimpleWhiteboard] Could not save Explore search:', error); }
    renderExploreCards();
  });
  refreshExplore.addEventListener('click', () => loadExplore(true));
  exploreMore.addEventListener('click', () => loadExplore(false));
  window.addEventListener('simplewhiteboard:explore-request', () => {
    if (!exploreRows.length) loadExplore(true);
  });


  function profileUrl(username) {
    const url = new URL(window.location.href);
    url.search = '';
    url.hash = '';
    url.searchParams.set('profile', username);
    return url.toString();
  }

  const profileView = document.getElementById('profileView');
  const profileAvatar = document.getElementById('profileAvatar');
  const profileDisplayName = document.getElementById('profileDisplayName');
  const profileUsername = document.getElementById('profileUsername');
  const profileBio = document.getElementById('profileBio');
  const profileWorkCount = document.getElementById('profileWorkCount');
  const profileStatus = document.getElementById('profileStatus');
  const profileWorkGrid = document.getElementById('profileWorkGrid');
  const profilePostsStat = document.getElementById('profilePostsStat');
  const profileFollowingStat = document.getElementById('profileFollowingStat');
  const profileFollowersStat = document.getElementById('profileFollowersStat');
  const profileLikesStat = document.getElementById('profileLikesStat');
  const profileSavesStat = document.getElementById('profileSavesStat');
  const followProfileButton = document.getElementById('followProfileButton');
  const editProfileButton = document.getElementById('editProfileButton');
  const profileSignOutButton = document.getElementById('profileSignOutButton');
  const profileEditForm = document.getElementById('profileEditForm');
  const editDisplayName = document.getElementById('editDisplayName');
  const editBio = document.getElementById('editBio');
  const editAvatarFile = document.getElementById('editAvatarFile');
  const profileEditFeedback = document.getElementById('profileEditFeedback');
  let viewedProfile = null;
  let profileLoadingUsername = null;
  let profileLoadSequence = 0;
  let profileReloadRequested = false;


  async function toggleWorkRelation(table, workId, active) {
    if (!currentUser) { openModal(); return false; }
    const query = client.from(table);
    const key = table === 'work_likes' ? { user_id: currentUser.id, work_id: workId } : { user_id: currentUser.id, work_id: workId };
    const result = active ? await query.delete().match(key) : await query.insert(key);
    if (result.error) throw result.error;
    return !active;
  }

  async function renderProfileWorks(rows, isCurrent = () => true) {
    if (!isCurrent()) return;
    profileWorkGrid.querySelectorAll('img[src^="blob:"]').forEach(image => URL.revokeObjectURL(image.src));
    profileWorkGrid.replaceChildren();
    // A profile query should return unique work IDs; keep the UI resilient if
    // a repeated request or unexpected response contains the same work twice.
    const uniqueRows = [...new Map(rows.map(row => [row.id, row])).values()];
    for (const row of uniqueRows) {
      if (!isCurrent()) return;
      const card = document.createElement('article');
      card.className = 'explore-card profile-artwork-card';
      const link = document.createElement('a');
      link.className = 'explore-work-link';
      link.href = publicUrl(row.public_id);
      const preview = document.createElement('div');
      preview.className = 'explore-preview';
      if (row.previewUrl) {
        const image = document.createElement('img');
        image.src = row.previewUrl; image.alt = ''; image.loading = 'lazy'; preview.appendChild(image);
      } else {
        const fallback = document.createElement('span'); fallback.textContent = 'Whiteboard'; preview.appendChild(fallback);
      }
      const meta = document.createElement('div'); meta.className = 'explore-card-meta';
      const title = document.createElement('strong'); title.textContent = row.title || 'Untitled work';
      const date = document.createElement('small'); date.textContent = row.published_at ? 'Published ' + new Date(row.published_at).toLocaleDateString() : 'Public work';
      meta.append(title, date); link.append(preview, meta);
      const actions = document.createElement('div'); actions.className = 'artwork-social-actions';
      const like = document.createElement('button'); like.type = 'button'; like.className = 'social-action';
      const save = document.createElement('button'); save.type = 'button'; save.className = 'social-action';
      const [{ count: likes }, saveCountResult, ownLike, ownSave] = await Promise.all([
        client.from('work_likes').select('*', { count:'exact', head:true }).eq('work_id',row.id),
        client.rpc('get_work_save_count', { target_work_id: row.id }),
        currentUser ? client.from('work_likes').select('work_id').eq('work_id',row.id).eq('user_id',currentUser.id).maybeSingle() : Promise.resolve({data:null}),
        currentUser ? client.from('work_saves').select('work_id').eq('work_id',row.id).eq('user_id',currentUser.id).maybeSingle() : Promise.resolve({data:null})
      ]);
      if (!isCurrent()) return;
      let liked = Boolean(ownLike.data), saved = Boolean(ownSave.data);
      let likeCount = likes || 0, saveCount = saveCountResult?.data ?? 0;
      const updateActions = () => {
        like.textContent = (liked ? '♥ ' : '♡ ') + likeCount;
        save.textContent = (saved ? '▣ ' : '□ ') + saveCount;
        like.classList.toggle('selected',liked); save.classList.toggle('selected',saved);
        like.setAttribute('aria-label',liked?'Unlike artwork':'Like artwork');
        save.setAttribute('aria-label',saved?'Remove saved artwork':'Save artwork');
      };
      like.addEventListener('click',async()=>{try{liked=await toggleWorkRelation('work_likes',row.id,liked);likeCount+=liked?1:-1;updateActions();}catch(e){profileEditFeedback.textContent=e.message;}});
      save.textContent = saved ? 'Saved' : 'Save';
      save.addEventListener('click',async()=>{
        const url = new URL(publicUrl(row.public_id));
        history.pushState(null, '', url);
        await loadPublicWork();
        if (viewedPublicWork) openSavePublishedDialog();
      });
      updateActions(); actions.append(like,save); card.append(link,actions); profileWorkGrid.appendChild(card);
    }
  }

  function renderProfileAvatar(profile, fallbackName) {
    profileAvatar.replaceChildren();
    if (profile.avatar_path && client) {
      const { data } = client.storage.from('profile-avatars').getPublicUrl(profile.avatar_path);
      const image = document.createElement('img');
      image.src = data.publicUrl;
      image.alt = (fallbackName || profile.username) + ' profile picture';
      profileAvatar.appendChild(image);
    } else {
      profileAvatar.textContent = (fallbackName || profile.username || '?').trim()[0].toUpperCase();
    }
  }

  async function loadPublicProfile(username) {
    const profileKey = String(username || '').toLowerCase();
    if (profileLoadingUsername === profileKey) {
      // Auth restoration can request the same profile while the URL-driven
      // initial load is still running. Queue one fresh load after it completes
      // so ownership controls reflect the restored session without double cards.
      profileReloadRequested = true;
      return;
    }
    profileLoadingUsername = profileKey;
    const profileRequestSequence = ++profileLoadSequence;
    const isCurrentProfileRequest = () => profileRequestSequence === profileLoadSequence &&
      new URL(window.location.href).searchParams.get('profile')?.toLowerCase() === profileKey;
    publicWorkDetails.hidden = true;
    document.body.classList.add('public-profile');
    document.getElementById('homeView').hidden = true;
    document.getElementById('homeTab').hidden = true;
    document.getElementById('editorView').hidden = true;
    document.getElementById('drawingToolbar').hidden = true;
    document.getElementById('editorActions').hidden = true;
    document.getElementById('libraryView').hidden = true;
    document.getElementById('exploreView').hidden = true;
    document.getElementById('canvasTab').classList.remove('active');
    document.getElementById('libraryTab').classList.remove('active');
    document.getElementById('exploreTab').classList.remove('active');
    document.getElementById('canvasTab').setAttribute('aria-selected', 'false');
    document.getElementById('libraryTab').setAttribute('aria-selected', 'false');
    document.getElementById('exploreTab').setAttribute('aria-selected', 'false');
    profileView.hidden = false;
    profileStatus.textContent = 'Loading creator profile…';
    profileWorkGrid.replaceChildren();
    try {
      if (!client) throw new Error('Creator profiles are temporarily unavailable.');
      const { data: profile, error: profileError } = await client.from('profiles')
        .select('id, username, display_name, bio, avatar_path')
        .eq('username', username.toLowerCase()).maybeSingle();
      if (!isCurrentProfileRequest()) return;
      if (profileError) throw profileError;
      if (!profile) throw new Error('This creator profile could not be found.');
      viewedProfile = profile;
      const isOwnProfile = Boolean(currentUser && currentUser.id === profile.id);
      editProfileButton.hidden = !isOwnProfile;
      profileSignOutButton.hidden = !isOwnProfile;
      followProfileButton.hidden = isOwnProfile;
      profileEditForm.hidden = true;
      const name = profile.display_name || profile.username;
      profileDisplayName.textContent = name;
      profileUsername.textContent = '@' + profile.username;
      profileBio.textContent = profile.bio || '';
      profileBio.hidden = !profile.bio;
      renderProfileAvatar(profile, name);
      document.title = '@' + profile.username + ' — SimpleWhiteboard';
      const { data: works, error: worksError } = await client.from('works')
        .select('id, title, public_id, published_version_id, published_at')
        .eq('owner_id', profile.id).eq('status', 'published')
        .not('published_version_id', 'is', null)
        .order('published_at', { ascending: false });
      if (!isCurrentProfileRequest()) return;
      if (worksError) throw worksError;
      const publishedWorks = works || [];
      let totals = { posts_count: publishedWorks.length, following_count: 0, followers_count: 0, likes_count: 0, saves_count: 0 };
      try {
        const { data: stats, error: statsError } = await client.rpc('get_profile_stats', { target_profile_id: profile.id });
        if (statsError) throw statsError;
        totals = { ...totals, ...(stats?.[0] || {}) };
      } catch (statsError) {
        console.warn('[SimpleWhiteboard] Profile statistics are temporarily unavailable:', statsError);
      }
      if (!isCurrentProfileRequest()) return;
      profilePostsStat.textContent = totals.posts_count ?? publishedWorks.length;
      profileFollowingStat.textContent = totals.following_count ?? 0;
      profileFollowersStat.textContent = totals.followers_count ?? 0;
      profileLikesStat.textContent = totals.likes_count ?? 0;
      profileSavesStat.textContent = totals.saves_count ?? 0;
      profileWorkCount.textContent = publishedWorks.length + (publishedWorks.length === 1 ? ' posts' : ' posts');
      if (currentUser && !isOwnProfile) {
        let { data: existingFollow } = currentUser
          ? await client.from('profile_follows').select('followed_id').eq('follower_id', currentUser.id).eq('followed_id', profile.id).maybeSingle()
          : { data: null };
        if (!isCurrentProfileRequest()) return;
        let isFollowing = Boolean(existingFollow);
        followProfileButton.textContent = isFollowing ? 'Following' : 'Follow';
        followProfileButton.classList.toggle('primary', !isFollowing);
        followProfileButton.onclick = async () => {
          if (!currentUser) { openModal(); return; }
          followProfileButton.disabled = true;
          try {
            if (isFollowing) {
              const { error } = await client.from('profile_follows').delete().eq('follower_id', currentUser.id).eq('followed_id', profile.id);
              if (error) throw error;
              followProfileButton.textContent = 'Follow';
              isFollowing = false; existingFollow = null;
              followProfileButton.classList.add('primary');
              profileFollowersStat.textContent = Math.max(0, Number(profileFollowersStat.textContent) - 1);
            } else {
              const { error } = await client.from('profile_follows').insert({ follower_id: currentUser.id, followed_id: profile.id });
              if (error) throw error;
              followProfileButton.textContent = 'Following';
              isFollowing = true; existingFollow = { followed_id: profile.id };
              followProfileButton.classList.remove('primary');
              profileFollowersStat.textContent = Number(profileFollowersStat.textContent) + 1;
            }
          } catch (error) { profileStatus.textContent = error.message || 'Could not update follow status.'; }
          finally { followProfileButton.disabled = false; }
        };
      }
      const cards = await Promise.all(publishedWorks.map(async work => {
        const row = { ...work, previewUrl: '' };
        if (work.published_version_id) {
          const { data: version } = await client.from('work_versions')
            .select('preview_path').eq('id', work.published_version_id).maybeSingle();
          if (version?.preview_path) {
            const { data: preview } = await client.storage.from('work-previews').download(version.preview_path);
            if (preview) row.previewUrl = URL.createObjectURL(preview);
          }
        }
        return row;
      }));
      if (!isCurrentProfileRequest()) return;
      await renderProfileWorks(cards, isCurrentProfileRequest);
      if (!isCurrentProfileRequest()) return;
      profileStatus.textContent = cards.length ? '' : 'This creator has not published any work yet.';
      profileStatus.hidden = Boolean(cards.length);
      document.getElementById('profileBack').onclick = () => {
        const url = new URL(window.location.href);
        url.search = '';
        url.hash = '';
        history.pushState(null, '', url);
        document.title = 'SimpleWhiteboard';
        document.getElementById('exploreTab').click();
      };
    } catch (error) {
      if (!isCurrentProfileRequest()) return;
      profileDisplayName.textContent = 'Creator not found';
      profileUsername.textContent = '';
      profileBio.textContent = '';
      profileWorkCount.textContent = '';
      profileStatus.hidden = false;
      profileStatus.textContent = error.message || 'Could not load this creator profile.';
    } finally {
      if (profileLoadingUsername === profileKey && profileRequestSequence === profileLoadSequence) {
        profileLoadingUsername = null;
        if (profileReloadRequested) {
          profileReloadRequested = false;
          queueMicrotask(() => {
            const activeUsername = new URL(window.location.href).searchParams.get('profile');
            if (activeUsername && activeUsername.toLowerCase() === profileKey) {
              loadPublicProfile(activeUsername);
            }
          });
        }
      }
    }
  }

  async function loadRequestedProfile() {
    const username = new URL(window.location.href).searchParams.get('profile');
    if (username) await loadPublicProfile(username);
  }

  window.addEventListener('popstate', () => {
    const url = new URL(window.location.href);
    const profile = url.searchParams.get('profile');
    if (profile) { restoreMainNavigation(); loadPublicProfile(profile); }
    else if (url.searchParams.get('work')) loadPublicWork();
    else {
      restoreMainNavigation();
      window.simpleWhiteboardEditor?.clearPublicWork();
      publicWorkDetails.hidden = true;
      document.getElementById('exploreTab').click();
    }
  });


  profileSignOutButton.addEventListener('click', async () => {
    if (!currentUser || !viewedProfile || viewedProfile.id !== currentUser.id) return;
    if (!await (window.simpleWhiteboardConfirm?.({ title:'Sign out?', message:'Are you sure you want to sign out of your account?', confirmLabel:'Sign out', danger:false }) ?? Promise.resolve(window.confirm('Are you sure you want to sign out?')))) return;
    profileSignOutButton.disabled = true;
    profileSignOutButton.textContent = 'Signing out…';
    try {
      const { error } = await client.auth.signOut();
      if (error) throw error;
      await refreshSession(null);
      const url = new URL(window.location.href);
      url.search = '';
      url.hash = '';
      history.pushState(null, '', url);
      restoreMainNavigation();
      publicWorkDetails.hidden = true;
      document.title = 'SimpleWhiteboard';
      document.getElementById('exploreTab').click();
    } catch (error) {
      profileEditFeedback.textContent = error.message || 'Could not sign out.';
    } finally {
      profileSignOutButton.disabled = false;
      profileSignOutButton.textContent = 'Sign out';
    }
  });

  editProfileButton.addEventListener('click', () => {
    if (!viewedProfile || !currentUser || viewedProfile.id !== currentUser.id) return;
    editDisplayName.value = viewedProfile.display_name || '';
    editBio.value = viewedProfile.bio || '';
    profileEditFeedback.textContent = '';
    profileEditForm.hidden = false;
  });
  document.getElementById('cancelProfileEdit').addEventListener('click', () => { profileEditForm.hidden = true; });
  profileEditForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (!currentUser || !viewedProfile || viewedProfile.id !== currentUser.id) return;
    const nextName = editDisplayName.value.trim();
    const nextBio = editBio.value.trim();
    if (nextName.length > 40 || nextBio.length > 240) {
      profileEditFeedback.textContent = 'Display name must be at most 40 characters and bio at most 240.';
      return;
    }
    const saveButton = profileEditForm.querySelector('button[type="submit"]');
    saveButton.disabled = true;
    try {
      let avatarPath = viewedProfile.avatar_path || null;
      const avatarFile = editAvatarFile.files?.[0];
      if (avatarFile) {
        if (!['image/png','image/jpeg','image/webp'].includes(avatarFile.type) || avatarFile.size > 2 * 1024 * 1024) {
          throw new Error('Choose a PNG, JPEG or WebP image up to 2 MB.');
        }
        const extension = avatarFile.type === 'image/png' ? 'png' : avatarFile.type === 'image/webp' ? 'webp' : 'jpg';
        const nextPath = currentUser.id + '/avatar-' + Date.now() + '.' + extension;
        const { error: uploadError } = await client.storage.from('profile-avatars').upload(nextPath, avatarFile, { contentType:avatarFile.type, upsert:false });
        if (uploadError) throw uploadError;
        avatarPath = nextPath;
      }
      const { data, error } = await client.from('profiles').update({
        display_name: nextName, bio: nextBio, avatar_path: avatarPath
      }).eq('id', currentUser.id).select('id, username, display_name, bio, avatar_path').single();
      if (error) throw error;
      currentProfile = data;
      viewedProfile = data;
      profileDisplayName.textContent = data.display_name || data.username;
      profileBio.textContent = data.bio || '';
      profileBio.hidden = !data.bio;
      renderProfileAvatar(data, data.display_name || data.username);
      editAvatarFile.value = '';
      profileEditForm.hidden = true;
      profileEditFeedback.textContent = 'Profile updated.';
      displayName.textContent = data.display_name || '@' + data.username;
    } catch (error) {
      profileEditFeedback.textContent = error.message || 'Could not update your profile.';
    } finally { saveButton.disabled = false; }
  });

  const creatorSearch = document.getElementById('creatorSearch');
  const creatorSearchResults = document.getElementById('creatorSearchResults');
  let creatorSearchRequest = 0;
  creatorSearch.addEventListener('input', async () => {
    const term = creatorSearch.value.trim();
    const requestId = ++creatorSearchRequest;
    creatorSearchResults.replaceChildren();
    creatorSearchResults.hidden = !term;
    if (term.length < 2) return;
    try {
      const safeTerm = term.replace(/[^a-zA-Z0-9 _-]/g, '').trim();
      if (safeTerm.length < 2) return;
      const { data: matches, error } = await client.from('profiles')
        .select('username, display_name').or('username.ilike.%' + safeTerm + '%,display_name.ilike.%' + safeTerm + '%')
        .limit(8);
      if (error) throw error;
      if (requestId !== creatorSearchRequest) return;
      if (!matches?.length) {
        const empty = document.createElement('p'); empty.textContent = 'No creators found.'; creatorSearchResults.appendChild(empty);
      } else {
        matches.forEach(profile => {
          const link = document.createElement('a');
          link.href = profileUrl(profile.username);
          const strong = document.createElement('strong'); strong.textContent = profile.display_name || profile.username;
          const username = document.createElement('span'); username.textContent = '@' + profile.username;
          link.append(strong, username); creatorSearchResults.appendChild(link);
        });
      }
    } catch (error) {
      if (requestId === creatorSearchRequest) {
        const message = document.createElement('p'); message.textContent = error.message || 'Creator search failed.'; creatorSearchResults.appendChild(message);
      }
    }
  });
  window.addEventListener('simplewhiteboard:auth-changed', event => {
    if (viewedPublicWork) {
      refreshPublicArtworkActions();
      loadPublicComments();
    }
    const user = event.detail?.user;
    const profile = event.detail?.profile;
    if (user && profile?.username) {
      button.textContent = '@' + profile.username;
      if (new URL(window.location.href).searchParams.has('profile')) loadPublicProfile(profile.username);
    } else {
      button.textContent = 'Sign in';
      followProfileButton.hidden = true;
    }
  });

    loadRequestedProfile();

  if (!client) {
    button.disabled = true;
    button.title = 'Supabase account services are unavailable';
    return;
  }

  client.auth.onAuthStateChange((event, session) => {
    if (event === 'PASSWORD_RECOVERY') {
      modal.hidden = false;
      signedInPanel.hidden = true;
      form.hidden = false;
      setMode('recovery');
      passwordInput.value = '';
      passwordConfirmInput.value = '';
      passwordInput.focus();
    }
    // Defer profile I/O outside Supabase's auth callback to avoid re-entrant
    // calls while its internal auth lock is held.
    Promise.resolve().then(() => refreshSession(session));
  });
  client.auth.getSession().then(({ data, error }) => {
    if (error) console.error('[SimpleWhiteboard] Could not restore session:', error);
    return refreshSession(data?.session || null);
  });
})();
