// The Vidalune account pages: sign up or in, link a server with its code, see and unlink servers.
import { pageAddresses, waitForRelay } from './open.js';

(() => {
  const nl = (navigator.language || '').toLowerCase().startsWith('nl');
  document.documentElement.lang = nl ? 'nl' : 'en';
  const T = nl
    ? {
        title: 'Vidalune-account', intro: 'Met een Vidalune-account vind je je eigen servers terug, ook buiten je thuisnetwerk.',
        email: 'E-mailadres', password: 'Wachtwoord', signIn: 'Inloggen', signUp: 'Account maken', toSignUp: 'Nog geen account? Maak er een', toSignIn: 'Al een account? Log in',
        newPassword: 'Wachtwoord (minstens 8 tekens)', servers: 'Jouw servers', none: 'Nog geen servers gekoppeld.', link: 'Server koppelen',
        linkIntro: 'Zet op je server “Koppelen aan Vidalune-account” aan (Beheer → Vidalune-account) en vul de code in die je server toont.',
        code: 'Code', linkButton: 'Koppelen', linked: 'Gekoppeld: {name}.', online: 'online', offline: 'offline — laatst gezien {when}', unlink: 'Ontkoppelen',
        unlinkConfirm: '{name} ontkoppelen van je account?', signOut: 'Uitloggen', delete: 'Account verwijderen', deleteConfirm: 'Vul je wachtwoord in om je account te verwijderen. Je servers worden ontkoppeld.',
        deleteButton: 'Definitief verwijderen', version: 'versie {v}', privacy: 'Vidalune bewaart alleen je e-mailadres, een versleuteld wachtwoord en per server de naam, versie en het adres. Nooit je media of wat je kijkt.',
        failed: 'Dat lukte niet. Probeer het opnieuw.',
        openServer: 'Openen', opening: 'Openen…', leave: 'Verlaten', leaveConfirm: '{name} uit je lijst halen? Je kunt dan niet meer met je Vidalune-account op deze server inloggen.',
        member: 'gedeeld met jou', unreachable: '{name} is nu niet bereikbaar. Staat hij aan?', noAddress: 'Deze server heeft nog geen adres: zet op de server de relay aan of stel zijn adres in.',
        join: 'Server toevoegen', joinIntro: 'Gebruik je de server van iemand anders? Ga daar naar Account → Account → Vidalune-account en vul de code in die je daar krijgt.',
        joined: '{name} staat nu in je lijst.', choose: 'Andere server kiezen',
        remoteOn: 'Toegang op afstand: actief', remoteFounder: 'Toegang op afstand: actief, gratis en voor altijd', remoteUntil: 'Toegang op afstand: actief tot {date}', remoteOff: 'Toegang op afstand via Vidalune (relay en app.vidalune.com) is niet actief. Thuis, en op een eigen adres, werken je servers gewoon.',
        adminLink: 'Beheer',
        viewerOn: 'Toegang op afstand als kijker: actief', viewerUntil: 'Toegang op afstand als kijker: actief tot {date}',
        invited: 'Je bent uitgenodigd', invitedText: 'Je bent uitgenodigd om te kijken op {server}. Maak een Vidalune-account of log in om de uitnodiging aan te nemen.',
        inviteGone: 'Deze uitnodiging is niet (meer) geldig. Vraag om een nieuwe.', accepted: 'Je kunt nu kijken op {name}. Open hem hieronder.',
        forgot: 'Wachtwoord vergeten?', forgotTitle: 'Wachtwoord vergeten', forgotIntro: 'Vul het e-mailadres van je account in. We sturen je een link om een nieuw wachtwoord te kiezen.',
        sendLink: 'Link sturen', forgotSent: 'Als er een account is met {email}, staat er nu een e-mail met een link in je inbox. Kijk ook bij spam. De link werkt 1 uur.',
        resetTitle: 'Nieuw wachtwoord kiezen', resetButton: 'Wachtwoord opslaan', resetDone: 'Je nieuwe wachtwoord is opgeslagen. Je bent overal anders afgemeld.',
        linkBroken: 'Deze link werkt niet (meer). Vraag een nieuwe aan.',
        claimSent: 'Er staat al een account klaar voor {email}. We hebben een e-mail gestuurd met een link om je wachtwoord te kiezen.',
        signedUp: 'Je account is gemaakt. We hebben een e-mail gestuurd naar {email}: klik op de link om je adres te bevestigen.',
        verifyBanner: 'Bevestig je e-mailadres met de link die we je stuurden. Zo krijg je je account altijd terug als je je wachtwoord vergeet.',
        resend: 'Opnieuw sturen', resent: 'Verstuurd. Kijk ook bij spam.', verified: 'Je e-mailadres is bevestigd.', emailChanged: 'Je e-mailadres is gewijzigd naar {email}.',
        settings: 'Account', changeEmail: 'E-mailadres wijzigen', newEmail: 'Nieuw e-mailadres', changeEmailButton: 'Link sturen',
        emailPending: 'Open de link die we naar {email} stuurden om de wijziging af te ronden.',
        changePassword: 'Wachtwoord wijzigen', currentPassword: 'Huidig wachtwoord', changePasswordButton: 'Wachtwoord wijzigen', passwordChanged: 'Je wachtwoord is gewijzigd. Andere apparaten zijn afgemeld.',
        tvTitle: 'Inloggen op je tv', tvIntro: 'Vul de code in die de Vidalune-app op je tv toont. Je tv wordt dan ingelogd met dit account ({email}).',
        tvSignIn: 'Log eerst in met je Vidalune-account. Daarna vul je de code van je tv in.', tvButton: 'Verder', tvDone: 'Gelukt: je tv is ingelogd. Kijk op je tv.', toAccount: 'Naar je account',
        tvWarning: 'Bevestig alleen als deze code nu op je eigen tv staat. Kreeg je deze link of QR-code van iemand anders? Bevestig dan niet: die persoon krijgt anders toegang tot je account en je servers.',
        tvCheckIntro: 'Je zit niet op hetzelfde netwerk als de tv. Vul ter controle ook de controlecode in die op de tv onder de code staat.', tvCheck: 'Controlecode (4 cijfers)', tvConfirm: 'Ja, dit is mijn tv', cancel: 'Annuleren',
      }
    : {
        title: 'Vidalune account', intro: 'With a Vidalune account you find your own servers again, also outside your home network.',
        email: 'Email address', password: 'Password', signIn: 'Sign in', signUp: 'Create account', toSignUp: 'No account yet? Create one', toSignIn: 'Already have an account? Sign in',
        newPassword: 'Password (at least 8 characters)', servers: 'Your servers', none: 'No servers linked yet.', link: 'Link a server',
        linkIntro: 'On your server, turn on “Link to a Vidalune account” (Admin → Vidalune account) and enter the code it shows.',
        code: 'Code', linkButton: 'Link', linked: 'Linked: {name}.', online: 'online', offline: 'offline — last seen {when}', unlink: 'Unlink',
        unlinkConfirm: 'Unlink {name} from your account?', signOut: 'Sign out', delete: 'Delete account', deleteConfirm: 'Enter your password to delete your account. Your servers are unlinked.',
        deleteButton: 'Delete for good', version: 'version {v}', privacy: 'Vidalune keeps only your email address, an encrypted password and, per server, its name, version and address. Never your media or what you watch.',
        failed: 'That did not work. Try again.',
        openServer: 'Open', opening: 'Opening…', leave: 'Leave', leaveConfirm: 'Remove {name} from your list? You can then no longer sign in there with your Vidalune account.',
        member: 'shared with you', unreachable: '{name} cannot be reached right now. Is it on?', noAddress: 'This server has no address yet: turn the relay on or set its address on the server.',
        join: 'Add a server', joinIntro: 'Using someone else\'s server? There, go to Account → Account → Vidalune account and enter the code you get.',
        joined: '{name} is in your list now.', choose: 'Choose another server',
        remoteOn: 'Remote access: active', remoteFounder: 'Remote access: active, free and for life', remoteUntil: 'Remote access: active until {date}', remoteOff: 'Remote access through Vidalune (relay and app.vidalune.com) is not active. At home, and at an address of your own, your servers work as always.',
        adminLink: 'Admin',
        viewerOn: 'Remote access as a viewer: active', viewerUntil: 'Remote access as a viewer: active until {date}',
        invited: 'You are invited', invitedText: 'You are invited to watch on {server}. Create a Vidalune account or sign in to accept.',
        inviteGone: 'This invitation is not valid (any more). Ask for a new one.', accepted: 'You can watch on {name} now. Open it below.',
        forgot: 'Forgot password?', forgotTitle: 'Forgot password', forgotIntro: 'Enter the email address of your account. We send you a link to choose a new password.',
        sendLink: 'Send link', forgotSent: 'If there is an account for {email}, an email with a link is in your inbox now. Check your spam folder too. The link works for 1 hour.',
        resetTitle: 'Choose a new password', resetButton: 'Save password', resetDone: 'Your new password is saved. You were signed out everywhere else.',
        linkBroken: 'This link does not work (any more). Ask for a new one.',
        claimSent: 'An account is ready for {email}. We sent an email with a link to choose your password.',
        signedUp: 'Your account is ready. We sent an email to {email}: click the link to confirm your address.',
        verifyBanner: 'Confirm your email address with the link we sent you. That way you can always get your account back if you forget your password.',
        resend: 'Send again', resent: 'Sent. Check your spam folder too.', verified: 'Your email address is confirmed.', emailChanged: 'Your email address was changed to {email}.',
        settings: 'Account', changeEmail: 'Change email address', newEmail: 'New email address', changeEmailButton: 'Send link',
        emailPending: 'Open the link we sent to {email} to finish the change.',
        changePassword: 'Change password', currentPassword: 'Current password', changePasswordButton: 'Change password', passwordChanged: 'Your password was changed. Other devices were signed out.',
        tvTitle: 'Sign in on your TV', tvIntro: 'Enter the code the Vidalune app shows on your TV. Your TV is then signed in with this account ({email}).',
        tvSignIn: 'Sign in with your Vidalune account first. Then enter the code from your TV.', tvButton: 'Continue', tvDone: 'Done: your TV is signed in. Have a look at your TV.', toAccount: 'Go to your account',
        tvWarning: 'Only confirm if this code is on your own TV right now. Did someone else send you this link or QR code? Then do not confirm: that person would get access to your account and your servers.',
        tvCheckIntro: 'You are not on the same network as the TV. To make sure, also enter the check code shown on the TV under the code.', tvCheck: 'Check code (4 digits)', tvConfirm: 'Yes, this is my TV', cancel: 'Cancel',
      };
  // On app.vidalune.com these pages live under /_vl (the rest of that site is the chosen server).
  const BASE = location.pathname === '/_vl' || location.pathname.startsWith('/_vl/') ? '/_vl' : '';
  const page = location.pathname.slice(BASE.length) || '/';
  // The website's links (home, install) belong to vidalune.com, not to app.vidalune.com.
  if (BASE) document.querySelector('.site-links')?.remove();
  const t = (key, vars = {}) => T[key].replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '');
  const view = document.getElementById('view');
  const show = (...nodes) => view.replaceChildren(...nodes.flat().filter((n) => n !== null && n !== undefined && n !== false));
  const el = (tag, attrs = {}, ...children) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (v !== false && v !== null && v !== undefined) e.setAttribute(k, v === true ? '' : v);
    }
    for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) e.append(c);
    return e;
  };
  async function api(method, url, body) {
    // The language travels along, for any email the request sends.
    const payload = body ? { ...body, lang: nl ? 'nl' : 'en' } : undefined;
    const res = await fetch(BASE + url, { method, headers: payload ? { 'Content-Type': 'application/json' } : {}, body: payload ? JSON.stringify(payload) : undefined, credentials: 'same-origin' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error || t('failed')), { status: res.status });
    return data;
  }
  // A code handed over in the address (/link#K7F3-Q9MA), kept until someone is signed in.
  const pendingCode = () => (location.hash.length > 1 ? decodeURIComponent(location.hash.slice(1)) : '');
  const when = (ms) => new Date(ms).toLocaleString(nl ? 'nl-NL' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' });
  /** "Remote access: active until …", "… as a viewer …", or not active. */
  const planText = (remote) => {
    if (!remote || !remote.active) return t('remoteOff');
    if (remote.founder) return t('remoteFounder');
    const viewer = remote.kind === 'viewer';
    return remote.until ? t(viewer ? 'viewerUntil' : 'remoteUntil', { date: day(remote.until) }) : t(viewer ? 'viewerOn' : 'remoteOn');
  };
  const day = (ms) => new Date(ms).toLocaleDateString(nl ? 'nl-NL' : 'en-GB', { dateStyle: 'medium' });

  const LAST = 'vidalune.lastServer';
  const remember = (id) => { try { localStorage.setItem(LAST, id); } catch { /* private window */ } };
  const lastServer = () => { try { return localStorage.getItem(LAST); } catch { return null; } };
  const hasAddress = (s) => Boolean(s.endpoints?.length || s.directAccess?.url || s.url || s.relayUrl);

  /** Whether this browser reaches an address (any answer counts; a network error does not). */
  async function reachable(url) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    try {
      await fetch(`${url}/api/server/info`, { mode: 'no-cors', cache: 'no-store', signal: controller.signal });
      return true;
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Opens a server, signed in. On app.vidalune.com: right here, through its relay (the choice is
   * remembered). Elsewhere, or without the relay: a one-time ticket, at its own address when this
   * browser reaches it, else at its relay address.
   */
  async function openServer(s, me) {
    // A relay that is reconnecting (the server restarted, the network hiccuped): a few seconds more.
    if (s.relayUrl && !s.relayConnected) {
      s = await waitForRelay(s, async () => (await api('GET', '/api/servers')).find((x) => x.id === s.id) ?? null);
    }
    if (s.relayUrl && s.relayConnected) {
      remember(s.id);
      if (BASE) return location.assign(`${BASE}/open?server=${encodeURIComponent(s.id)}`);
      // From vidalune.com: on to app.vidalune.com, signed in there, with this server chosen.
      if (me && me.appUrl) return location.assign((await api('POST', '/api/handoff', { server: s.id })).url);
    }
    const { ticket, addresses } = await api('POST', `/api/servers/${encodeURIComponent(s.id)}/open`);
    // Only where the web interface can open: never the direct or home-network addresses (media only).
    const pages = pageAddresses(addresses, s);
    if (!pages.length) throw new Error(addresses.length ? t('unreachable', { name: s.name }) : t('noAddress'));
    let target = null;
    for (const a of pages) if (await reachable(a)) { target = a; break; }
    if (!target) throw new Error(t('unreachable', { name: s.name }));
    remember(s.id);
    location.assign(`${target}/sso?ticket=${encodeURIComponent(ticket)}`);
  }

  function form(fields, submitLabel, onSubmit) {
    const error = el('p', { class: 'error', role: 'alert' });
    const button = el('button', { type: 'submit' }, submitLabel);
    const f = el('form', {
      onsubmit: async (e) => {
        e.preventDefault();
        error.textContent = '';
        button.disabled = true;
        try {
          await onSubmit(Object.fromEntries(new FormData(f)));
        } catch (err) {
          error.textContent = err.message;
        } finally {
          button.disabled = false;
        }
      },
    }, fields, error, button);
    return f;
  }

  /** An invitation link (/invite#…): which server, then signing up or in to accept it. */
  const inviting = () => page === '/invite' && pendingCode();
  async function invitePage() {
    let info;
    try {
      info = await api('POST', '/api/invite', { token: pendingCode() });
    } catch {
      return show(el('h1', {}, t('invited')), el('p', { class: 'error', role: 'alert' }, t('inviteGone')), el('a', { href: `${BASE}/account` }, t('title')));
    }
    signIn('up', [el('h1', {}, t('invited')), el('p', {}, t('invitedText', { server: info.server }))]);
  }

  function signIn(mode = 'in', header = null) {
    const up = mode === 'up';
    show(
      header ?? [el('h1', {}, t('title')), el('p', {}, t('intro'))],
      el('div', { class: 'card' },
        form([
          el('label', {}, t('email'), el('input', { name: 'email', type: 'email', autocomplete: 'email', required: true })),
          el('label', {}, up ? t('newPassword') : t('password'), el('input', { name: 'password', type: 'password', autocomplete: up ? 'new-password' : 'current-password', minlength: up ? 8 : null, required: true })),
        ], up ? t('signUp') : t('signIn'), async (v) => {
          const res = await api('POST', up ? '/api/account' : '/api/login', v);
          // An account made for this address already: its password is chosen through the email.
          if (res.pending === 'email') return showMessage(t('title'), t('claimSent', { email: res.email }));
          await home(up ? 'signedUp' : '');
        }),
      ),
      up ? null : el('button', { class: 'link', type: 'button', onclick: () => forgotPage() }, t('forgot')),
      el('button', { class: 'link', type: 'button', onclick: () => signIn(up ? 'in' : 'up', header) }, up ? t('toSignIn') : t('toSignUp')),
      el('p', { class: 'small' }, t('privacy')),
    );
  }

  const showMessage = (title, text) => show(el('h1', {}, title), el('p', { class: 'ok', role: 'status' }, text), el('a', { href: `${BASE}/account` }, t('signIn')));

  /** "Forgot password?": a link to choose a new one, by email. */
  function forgotPage() {
    show(
      el('h1', {}, t('forgotTitle')),
      el('p', {}, t('forgotIntro')),
      el('div', { class: 'card' },
        form([el('label', {}, t('email'), el('input', { name: 'email', type: 'email', autocomplete: 'email', required: true }))], t('sendLink'), async (v) => {
          await api('POST', '/api/password/forgot', v);
          showMessage(t('forgotTitle'), t('forgotSent', { email: v.email }));
        }),
      ),
      el('button', { class: 'link', type: 'button', onclick: () => signIn() }, t('toSignIn')),
    );
  }

  /** The link from the email (/reset#…): a new password, then signed in. */
  function resetPage() {
    const token = pendingCode();
    show(
      el('h1', {}, t('resetTitle')),
      el('div', { class: 'card' },
        form([el('label', {}, t('newPassword'), el('input', { name: 'password', type: 'password', autocomplete: 'new-password', minlength: 8, required: true }))], t('resetButton'), async (v) => {
          await api('POST', '/api/password/reset', { token, password: v.password });
          history.replaceState(null, '', `${BASE}/account`);
          await home('resetDone');
        }),
      ),
    );
  }

  /** The link from the email (/verify#… or /email#…): the address is confirmed or changed, on any device. */
  async function confirmLink() {
    const token = pendingCode();
    history.replaceState(null, '', `${BASE}/account`);
    try {
      const res = await api('POST', '/api/email/confirm', { token });
      return home(res.purpose === 'email' ? t('emailChanged', { email: res.email }) : t('verified'));
    } catch (err) {
      return home('', err.status === 400 ? t('linkBroken') : err.message);
    }
  }

  async function home(message = '', problem = '') {
    let me;
    try {
      me = await api('GET', '/api/account');
    } catch {
      if (inviting()) return invitePage();
      if (page === '/tv') return signIn('in', [el('h1', {}, t('tvTitle')), el('p', {}, t('tvSignIn'))]);
      // A link opened on a device that is not signed in: what happened, then signing in.
      if (message || problem) return show(el('h1', {}, t('title')), message ? el('p', { class: 'ok', role: 'status' }, message) : null, problem ? el('p', { class: 'error', role: 'alert' }, problem) : null, el('button', { type: 'button', onclick: () => signIn() }, t('signIn')));
      if (new URLSearchParams(location.search).has('forgot')) return forgotPage();
      return signIn(pendingCode() || new URLSearchParams(location.search).has('new') ? 'up' : 'in');
    }
    // Messages after signing up or choosing a password (they need the address, known only now).
    if (message === 'signedUp') message = me.mail ? t('signedUp', { email: me.email }) : '';
    if (message === 'resetDone') message = t('resetDone');
    if (page === '/tv') return tvPage(me);
    if (inviting()) {
      // Accepted: straight into the server (it makes a user for this account there).
      let s;
      try {
        s = await api('POST', '/api/invite/accept', { token: pendingCode() });
      } catch (err) {
        history.replaceState(null, '', `${BASE}/servers`);
        return home('', err.status === 404 ? t('inviteGone') : err.message);
      }
      history.replaceState(null, '', `${BASE}/servers`);
      try {
        if (hasAddress(s)) return await openServer(s, me);
      } catch {
        /* the list, with the server in it */
      }
      return home(t('accepted', { name: s.name }));
    }
    const list = await api('GET', '/api/servers');
    const joining = page === '/join';
    // Straight into the server used last time (app.vidalune.com), unless asked to choose.
    const params = new URLSearchParams(location.search);
    // Back from app.vidalune.com/_vl/open: the server chosen could not be reached through its relay.
    const offline = list.find((s) => s.id === params.get('offline'));
    const warning = problem || (!message && offline ? t('unreachable', { name: offline.name }) : '');
    // The server used last time; with only one server, that one.
    const openable = list.filter(hasAddress);
    const last = openable.find((s) => s.id === lastServer()) ?? (list.length === 1 ? openable[0] : undefined);
    if (!message && !warning && !offline && !joining && !pendingCode() && !params.has('choose') && location.hostname.startsWith('app.') && last) {
      try {
        return await openServer(last, me);
      } catch (err) {
        // The list instead, saying why.
        return home('', err.message || t('unreachable', { name: last.name }));
      }
    }
    const joinCard = el('div', { class: 'card' },
      el('h1', {}, t('join')),
      el('p', {}, t('joinIntro')),
      form([el('label', {}, t('code'), el('input', { name: 'code', class: 'code', autocomplete: 'off', value: joining ? pendingCode() : '', maxlength: 12, required: true }))], t('linkButton'), async (v) => {
        const s = await api('POST', '/api/join', v);
        history.replaceState(null, '', `${BASE}/servers`);
        await home(t('joined', { name: s.name }));
      }),
    );
    const linkCard = el('div', { class: 'card' },
      el('h1', {}, t('link')),
      el('p', {}, t('linkIntro')),
      form([el('label', {}, t('code'), el('input', { name: 'code', class: 'code', autocomplete: 'off', value: joining ? '' : pendingCode(), maxlength: 12, required: true }))], t('linkButton'), async (v) => {
        const s = await api('POST', '/api/link', v);
        history.replaceState(null, '', `${BASE}/servers`);
        await home(t('linked', { name: s.name }));
      }),
    );
    show(
      el('div', { class: 'row' },
        el('span', { class: 'small' }, me.email),
        el('span', { class: 'actions' },
          me.ceo && !BASE ? el('a', { href: '/admin' }, t('adminLink')) : null,
          el('button', { class: 'link', type: 'button', onclick: async () => { await api('POST', '/api/logout'); signIn(); } }, t('signOut')),
        ),
      ),
      el('p', { class: 'small' }, planText(me.remote)),
      me.mail && !me.emailVerified ? verifyBanner() : null,
      message ? el('p', { class: 'ok', role: 'status' }, message) : null,
      warning ? el('p', { class: 'error', role: 'alert' }, warning) : null,
      el('div', { class: 'card' },
        el('h1', {}, t('servers')),
        list.length === 0
          ? el('p', {}, t('none'))
          : el('ul', { class: 'servers' }, list.map((s) =>
              el('li', {},
                el('div', { class: 'row' },
                  el('strong', {}, s.name, s.role === 'member' ? el('span', { class: 'small' }, ` · ${t('member')}`) : null),
                  el('span', { class: 'actions' },
                    el('button', {
                      type: 'button',
                      disabled: !hasAddress(s),
                      onclick: async (e) => {
                        const b = e.currentTarget;
                        b.disabled = true;
                        b.textContent = t('opening');
                        try {
                          await openServer(s, me);
                        } catch (err) {
                          b.disabled = false;
                          b.textContent = t('openServer');
                          alert(err.message || t('unreachable', { name: s.name }));
                        }
                      },
                    }, t('openServer')),
                    el('button', {
                      class: 'ghost',
                      type: 'button',
                      onclick: async () => {
                        if (confirm(t(s.role === 'member' ? 'leaveConfirm' : 'unlinkConfirm', { name: s.name }))) {
                          await api('DELETE', `/api/servers/${encodeURIComponent(s.id)}`);
                          await home();
                        }
                      },
                    }, s.role === 'member' ? t('leave') : t('unlink')),
                  ),
                ),
                el('div', { class: 'small' },
                  el('span', { class: s.online ? 'dot on' : 'dot' }),
                  s.online ? t('online') : t('offline', { when: when(s.lastSeenAt) }), ' · ', t('version', { v: s.version }),
                  !hasAddress(s) ? [' · ', t('noAddress')] : null,
                ),
              ))),
      ),
      joining ? joinCard : el('details', {}, el('summary', {}, t('join')), joinCard),
      (pendingCode() && !joining) || list.length === 0 ? linkCard : el('details', {}, el('summary', {}, t('link')), linkCard),
      settingsCard(me),
      el('details', {},
        el('summary', { class: 'small' }, t('delete')),
        el('div', { class: 'card' },
          el('p', {}, t('deleteConfirm')),
          form([el('label', {}, t('password'), el('input', { name: 'password', type: 'password', autocomplete: 'current-password', required: true }))], t('deleteButton'), async (v) => {
            await api('DELETE', '/api/account', v);
            signIn('up');
          }),
        ),
      ),
    );
  }

  /**
   * vidalune.com/tv: the code the app on a TV shows, so that TV signs in with this account. Never in
   * one click: a code from a link someone else sent would sign their device in. So a warning and a
   * confirmation, and from another network than the TV's the check code that only the TV shows.
   */
  function tvPage(me) {
    show(
      el('div', { class: 'row' }, el('span', { class: 'small' }, me.email)),
      el('h1', {}, t('tvTitle')),
      el('p', {}, t('tvIntro', { email: me.email })),
      el('div', { class: 'card' },
        form([el('label', {}, t('code'), el('input', { name: 'code', class: 'code', autocomplete: 'off', autocapitalize: 'characters', value: pendingCode(), maxlength: 12, required: true, autofocus: true }))], t('tvButton'), async (v) => {
          const { sameNetwork } = await api('POST', '/api/tv/lookup', v);
          tvConfirmPage(me, v.code, sameNetwork);
        }),
      ),
    );
  }

  function tvConfirmPage(me, code, sameNetwork) {
    history.replaceState(null, '', `${BASE}/tv`);
    show(
      el('div', { class: 'row' }, el('span', { class: 'small' }, me.email)),
      el('h1', {}, t('tvTitle')),
      el('p', { class: 'code' }, code.toUpperCase()),
      el('p', { class: 'notice', role: 'alert' }, t('tvWarning')),
      el('div', { class: 'card' },
        sameNetwork ? null : el('p', {}, t('tvCheckIntro')),
        form(sameNetwork ? [] : [el('label', {}, t('tvCheck'), el('input', { name: 'check', inputmode: 'numeric', autocomplete: 'off', maxlength: 4, pattern: '[0-9]{4}', required: true }))], t('tvConfirm'), async (v) => {
          await api('POST', '/api/tv/confirm', { code, ...v });
          show(el('h1', {}, t('tvTitle')), el('p', { class: 'ok', role: 'status' }, t('tvDone')), el('a', { href: `${BASE}/account` }, t('toAccount')));
        }),
      ),
      el('a', { href: `${BASE}/account` }, t('cancel')),
    );
  }

  /** "Confirm your email address", with a button to send the link again. */
  function verifyBanner() {
    const status = el('span', { class: 'small', role: 'status' });
    return el('p', { class: 'notice' }, t('verifyBanner'), ' ',
      el('button', { class: 'link', type: 'button', onclick: async (e) => {
        e.currentTarget.disabled = true;
        try {
          await api('POST', '/api/account/verify', {});
          status.textContent = t('resent');
        } catch (err) {
          status.textContent = err.message;
          e.currentTarget.disabled = false;
        }
      } }, t('resend')), ' ', status);
  }

  /** Account settings: another email address (with mail set up) and another password. */
  function settingsCard(me) {
    const done = el('p', { class: 'ok', role: 'status' });
    return el('details', {},
      el('summary', {}, t('settings')),
      el('div', { class: 'card' },
        done,
        me.mail ? [
          el('h2', {}, t('changeEmail')),
          form([
            el('label', {}, t('newEmail'), el('input', { name: 'email', type: 'email', autocomplete: 'email', required: true })),
            el('label', {}, t('password'), el('input', { name: 'password', type: 'password', autocomplete: 'current-password', required: true })),
          ], t('changeEmailButton'), async (v) => {
            const res = await api('POST', '/api/account/email', v);
            done.textContent = t('emailPending', { email: res.pending });
          }),
        ] : null,
        el('h2', {}, t('changePassword')),
        form([
          el('label', {}, t('currentPassword'), el('input', { name: 'current', type: 'password', autocomplete: 'current-password', required: true })),
          el('label', {}, t('newPassword'), el('input', { name: 'password', type: 'password', autocomplete: 'new-password', minlength: 8, required: true })),
        ], t('changePasswordButton'), async (v) => {
          await api('POST', '/api/account/password', v);
          done.textContent = t('passwordChanged');
        }),
      ),
    );
  }

  // Links from an email: choosing a password, or confirming an address.
  if (page === '/reset' && pendingCode()) resetPage();
  else if ((page === '/verify' || page === '/email') && pendingCode()) void confirmLink();
  else void home();
})();
