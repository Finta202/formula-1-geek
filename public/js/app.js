import { initialiseAuth, getIdToken } from './auth.js';

const state = {
  user: null,
  profile: null,
  dashboard: null,
  tracks: [],
  selectedTrackId: null,
  globalLoaded: false,
  groupsLoaded: false,
  tracksLoaded: false,
  adminLoaded: false
};

const $ = (selector, parent = document) => parent.querySelector(selector);
const $$ = (selector, parent = document) => [...parent.querySelectorAll(selector)];

function escapeHTML(value = '') {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function slugify(value = '') {
  return String(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

function formatDateTime(value, withYear = true) {
  if (!value) return 'Termin nije dostupan';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Termin nije dostupan';
  return new Intl.DateTimeFormat('hr-HR', {
    day: '2-digit',
    month: '2-digit',
    ...(withYear ? { year: 'numeric' } : {}),
    hour: '2-digit',
    minute: '2-digit'
  }).format(date);
}

function formatHeaderDate() {
  const date = new Date();
  return new Intl.DateTimeFormat('hr-HR', {
    weekday: 'short',
    day: 'numeric',
    month: 'numeric',
    year: 'numeric'
  }).format(date);
}

function isPast(value) {
  return new Date(value).getTime() <= Date.now();
}

function timeUntil(value) {
  const milliseconds = new Date(value).getTime() - Date.now();
  if (milliseconds <= 0) return 'Utrka je započela';

  const totalMinutes = Math.floor(milliseconds / 60000);
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) return `${days} d ${hours} h`;
  if (hours > 0) return `${hours} h ${minutes} min`;
  return `${minutes} min`;
}

function sessionById(race, id) {
  return race?.sessions?.find((session) => session.id === id) || null;
}

function driverById(driverId) {
  return state.dashboard?.drivers?.find((driver) => driver.id === driverId) || null;
}

function driverName(driverId) {
  const driver = driverById(driverId);
  return driver?.fullName || driver?.abbreviation || driverId;
}

function driverLabel(driver) {
  if (!driver) return '';
  return `${driver.fullName || driver.id}${driver.teamName ? ` · ${driver.teamName}` : ''}`;
}

function raceDisplayName(race) {
  return (
    race?.displayEventName ||
    race?.eventName ||
    race?.name ||
    'Grand Prix'
  );
}

function raceDisplayRound(race) {
  return race?.displayRound ?? race?.round ?? '—';
}

function showToast(message, type = 'success') {
  const toast = $('#toast');
  toast.textContent = message;
  toast.className = `toast is-visible ${type}`;
  window.clearTimeout(showToast.timer);
  showToast.timer = window.setTimeout(() => {
    toast.className = 'toast';
  }, 3600);
}

async function api(url, options = {}) {
  const token = await getIdToken();
  const response = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {})
    }
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.message || 'Zahtjev prema poslužitelju nije uspio.');
  }
  return payload;
}

function setAppVisibility(isSignedIn) {
  $('#auth-view').classList.toggle('is-hidden', isSignedIn);
  $('#app-view').classList.toggle('is-hidden', !isSignedIn);
}

function setActiveView(viewId) {
  $$('.content-view').forEach((view) => view.classList.toggle('is-hidden', view.id !== viewId));
  $$('.nav-item').forEach((item) => item.classList.toggle('is-active', item.dataset.view === viewId));
}

const TEAM_COLOURS = {
  Mercedes: '#27F4D2',
  Ferrari: '#E8002D',
  McLaren: '#FF8000',
  'Red Bull Racing': '#3671C6',
  'Racing Bulls': '#6692FF',
  Alpine: '#FF87BC',
  Audi: '#B6BABD',
  'Haas F1 Team': '#B6BABD',
  Haas: '#B6BABD',
  Williams: '#64C4FF',
  'Aston Martin': '#229971',
  Cadillac: '#D9D9D9'
};

function getDriverFromResult(result) {
  const byId = driverById(result.driverId);

  if (byId) return byId;

  return state.dashboard?.drivers?.find(
    (driver) =>
      String(driver.abbreviation || '').toUpperCase() ===
      String(result.abbreviation || '').toUpperCase()
  ) || null;
}

function getResultTeamName(result) {
  const resultTeam = String(result.teamName || '').trim();

  if (resultTeam && resultTeam !== '—') {
    return resultTeam;
  }

  return getDriverFromResult(result)?.teamName || '—';
}

function getTeamColour(teamName) {
  return TEAM_COLOURS[teamName] || '#777B82';
}

function teamMarkup(teamName) {
  return `
    <span class="team-with-colour">
      <span
        class="team-colour-mark"
        style="--team-colour: ${getTeamColour(teamName)}"
        aria-hidden="true"
      ></span>
      ${escapeHTML(teamName)}
    </span>
  `;
}

function driverChampionshipMarkup(driver) {
  const teamName = driver.teamName || '—';

  return `
    <span class="championship-name-with-colour">
      <span
        class="championship-team-mark"
        style="--team-colour: ${getTeamColour(teamName)}"
        aria-hidden="true"
      ></span>

      <span>
        <strong>${escapeHTML(driver.fullName || driver.driverId || '—')}</strong>
        <small>${escapeHTML(teamName)}</small>
      </span>
    </span>
  `;
}

function constructorChampionshipMarkup(team) {
  const teamName = team.teamName || '—';

  return `
    <span class="constructor-name-with-colour">
      <span
        class="championship-team-mark"
        style="--team-colour: ${getTeamColour(teamName)}"
        aria-hidden="true"
      ></span>

      <strong>${escapeHTML(teamName)}</strong>
    </span>
  `;
}

function lapTimeToMilliseconds(value) {
  const raw = String(value ?? '')
    .trim()
    .replace(/^0 days\s+/i, '');

  if (!raw || raw === '—') return null;

  const parts = raw.split(':');

  if (parts.length !== 2 && parts.length !== 3) {
    return null;
  }

  const secondsPart = parts.pop();
  const minutesPart = parts.pop();
  const hoursPart = parts.length === 1 ? parts.pop() : '0';

  if (!/^\d+$/.test(minutesPart) || !/^\d+$/.test(hoursPart)) {
    return null;
  }

  const secondsMatch = /^(\d{1,2})(?:\.(\d+))?$/.exec(secondsPart);

  if (!secondsMatch) return null;

  const hours = Number(hoursPart);
  const minutes = Number(minutesPart);
  const seconds = Number(secondsMatch[1]);

  if (seconds > 59) return null;

  const milliseconds = Number(
    `${secondsMatch[2] || ''}000`.slice(0, 3)
  );

  return (
    ((hours * 60 * 60 + minutes * 60 + seconds) * 1000) +
    milliseconds
  );
}

function formatLapTime(value) {
  const milliseconds = lapTimeToMilliseconds(value);

  if (milliseconds === null) {
    return value && value !== '—' ? String(value) : '—';
  }

  const minutes = Math.floor(milliseconds / 60000);
  const seconds = Math.floor((milliseconds % 60000) / 1000);
  const thousandths = milliseconds % 1000;

  return `${minutes}:${String(seconds).padStart(2, '0')}.${String(thousandths).padStart(3, '0')}`;
}

function formatGap(milliseconds) {
  if (!Number.isFinite(milliseconds) || milliseconds <= 0) {
    return '—';
  }

  return `+${(milliseconds / 1000).toFixed(3)}`;
}

function renderSessionTable(results, caption, options = {}) {
  const {
    showTime = false,
    showGap = false
  } = options;

  if (!results?.length) return '';

  const preparedResults = results.map((result, index) => ({
    result,
    index,
    teamName: getResultTeamName(result),
    milliseconds: lapTimeToMilliseconds(result.time)
  }));

  const leader = showGap
    ? preparedResults.find((item) => item.milliseconds !== null)
    : null;

  return `
    <div class="table-wrap compact-table">
      <table>
        <caption class="sr-only">${escapeHTML(caption)}</caption>

        <thead>
          <tr>
            <th>P</th>
            <th>Vozač</th>
            <th>Tim</th>
            ${showTime ? '<th>Vrijeme</th>' : ''}
            ${showGap ? '<th>Gap</th>' : ''}
          </tr>
        </thead>

        <tbody>
          ${preparedResults
            .map(({ result, index, teamName, milliseconds }) => {
              const isLeader = leader?.result === result;

              const gap =
                showGap && leader && milliseconds !== null && !isLeader
                  ? formatGap(milliseconds - leader.milliseconds)
                  : '—';

              return `
                <tr>
                  <td>${escapeHTML(result.position ?? index + 1)}</td>

                  <td>
                    <strong>
                      ${escapeHTML(
                        result.abbreviation ||
                        result.fullName ||
                        result.driverId ||
                        '—'
                      )}
                    </strong>
                  </td>

                  <td>${teamMarkup(teamName)}</td>

                  ${
                    showTime
                      ? `<td class="lap-time-cell">${escapeHTML(formatLapTime(result.time))}</td>`
                      : ''
                  }

                  ${
                    showGap
                      ? `<td class="gap-cell">${escapeHTML(gap)}</td>`
                      : ''
                  }
                </tr>
              `;
            })
            .join('')}
        </tbody>
      </table>
    </div>
  `;
}

function sessionStatusMarkup(session, options = {}) {
  if (!session) {
    return '<p class="empty-state">Ova sesija nije dio vikenda.</p>';
  }

  if (session.results?.length) {
    return renderSessionTable(session.results, session.label, options);
  }

  return `
    <div class="session-start">
      <span class="session-start-icon" aria-hidden="true">◷</span>
      <div>
        <strong>Počinje ${formatDateTime(session.start)}</strong>
        <p>Rezultati će se prikazati nakon završetka sesije.</p>
      </div>
    </div>
  `;
}

function renderQualifyingCard(race) {
  const qualifying = sessionById(race, 'qualifying');
  return `
    <article class="content-card qualifying-card">
      <div class="card-heading">
        <div>
          <p class="eyebrow">STARTNI POREDAK</p>
          <h3>Qualy</h3>
        </div>
        ${qualifying?.results?.length ? '<span class="live-badge">ZAVRŠENO</span>' : '<span class="live-badge muted">RASPORED</span>'}
      </div>
      ${sessionStatusMarkup(qualifying, {
        showTime: true,
        showGap: true
      })}
    </article>`;
}

function normalizeDriverQuery(value = '') {
  return String(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function renderDriverCombobox(position, drivers, selectedDriverId = '') {
  const selectedDriver = drivers.find((driver) => driver.id === selectedDriverId);
  const selectedLabel = selectedDriver ? driverLabel(selectedDriver) : '';

  const options = drivers.map((driver) => {
    const label = driverLabel(driver);
    const searchText = normalizeDriverQuery(
      `${driver.fullName || ''} ${driver.abbreviation || ''} ${driver.teamName || ''}`
    );

    return `
      <button
        type="button"
        class="driver-option"
        role="option"
        aria-selected="${selectedDriverId === driver.id ? 'true' : 'false'}"
        data-driver-id="${escapeHTML(driver.id)}"
        data-label="${escapeHTML(label)}"
        data-search="${escapeHTML(searchText)}"
      >
        <strong>${escapeHTML(driver.fullName || driver.abbreviation || driver.id)}</strong>
        <small>${escapeHTML(driver.teamName || 'Nepoznat tim')}</small>
      </button>
    `;
  }).join('');

  return `
    <div class="driver-combobox">
      <input
        type="hidden"
        id="pick-${position}"
        name="pick-${position}"
        class="prediction-select"
        value="${escapeHTML(selectedDriverId)}"
      >

      <input
        type="text"
        class="driver-search-input"
        autocomplete="off"
        placeholder="Upiši ime vozača..."
        value="${escapeHTML(selectedLabel)}"
        data-selected-label="${escapeHTML(selectedLabel)}"
        aria-label="Pretraži vozača za ${position}. mjesto"
        aria-autocomplete="list"
        aria-expanded="false"
      >

      <span class="driver-search-icon" aria-hidden="true">⌄</span>

      <div class="driver-options" role="listbox">
        ${options}
        <p class="driver-no-results is-hidden">Nema pronađenih vozača.</p>
      </div>
    </div>
  `;
}

function renderPredictionForm(race, prediction, drivers) {
  const savedPicks = prediction?.picks || [];

  const selectRows = Array.from({ length: 10 }, (_, index) => {
    const position = index + 1;

    return `
      <tr>
        <td><span class="position-pill">${position}</span></td>
        <td>
          ${renderDriverCombobox(position, drivers, savedPicks[index] || '')}
        </td>
      </tr>
    `;
  }).join('');

  return `
    <article class="content-card prediction-card">
      <div class="card-heading">
        <div>
          <p class="eyebrow">RUNDA ${escapeHTML(raceDisplayRound(race))}</p>
          <h3>${escapeHTML(raceDisplayName(race))}</h3>
          <p class="card-subtitle">
            ${escapeHTML(race.location || '')}, ${escapeHTML(race.country || '')}
            · Start: ${formatDateTime(race.raceStart)}
          </p>
        </div>

        <div class="countdown-wrap">
          <span>Zaključavanje</span>
          <strong>${timeUntil(race.raceStart)}</strong>
        </div>
      </div>

      <div class="point-note">
        <span>✓ Točno mjesto <b>+5</b></span>
        <span>↕ Pogrešno mjesto <b>do −9</b></span>
        <span>× DNF <b>−9</b></span>
      </div>

      <form id="prediction-form" class="prediction-form" data-race-id="${escapeHTML(race.id)}" novalidate>
        <div class="table-wrap prediction-table-wrap">
          <table class="prediction-table">
            <thead>
              <tr>
                <th>Predikcija</th>
                <th>Vozač</th>
              </tr>
            </thead>
            <tbody>${selectRows}</tbody>
          </table>
        </div>

        <p id="prediction-form-message" class="form-message" role="status" aria-live="polite"></p>

        <button class="button button-primary" type="submit">
          ${prediction ? 'Ažuriraj predikciju' : 'Spremi predikciju'}
        </button>
      </form>
    </article>
  `;
}

function renderClosedPredictionCard(nextRace, reviewRace) {
  const nextText = nextRace
    ? `Sljedeća utrka je <strong>${escapeHTML(nextRace.eventName || nextRace.name || 'Grand Prix')}</strong>. Predikcije se otvaraju <strong>${formatDateTime(new Date(new Date(nextRace.raceStart).getTime() - 72 * 60 * 60 * 1000))}</strong>.`
    : 'Za ovu sezonu trenutačno nema sljedeće utrke u rasporedu.';

  return `
    <article class="content-card prediction-card prediction-closed-card">
      <div class="card-heading">
        <div>
          <p class="eyebrow">PREDIKCIJE SU TRENUTAČNO ZATVORENE</p>
          <h3>Čekamo sljedeći Grand Prix</h3>
        </div>
        <span class="live-badge muted">ZATVORENO</span>
      </div>
      <p class="closed-copy">${nextText}</p>
      ${reviewRace ? `<p class="card-subtitle">Prikaz bodova posljednje predikcije nalazi se niže na stranici.</p>` : ''}
    </article>`;
}

function renderDashboard() {
  const data = state.dashboard;
  $('#dashboard-loading').classList.add('is-hidden');
  $('#dashboard-content').classList.remove('is-hidden');
  $('#season-label').textContent = data.season;

  const mainRace = data.predictionRace || data.nextRace || data.reviewRace;
  const stateText = data.predictionRace
    ? `Predikcije su otvorene do ${formatDateTime(data.predictionRace.raceStart)}`
    : data.nextRace
      ? `Sljedeće otvaranje: ${formatDateTime(new Date(new Date(data.nextRace.raceStart).getTime() - 72 * 60 * 60 * 1000))}`
      : 'Sezona je završena';
  $('#prediction-state').textContent = stateText;

  $('#prediction-panel').innerHTML = `
    ${data.predictionRace ? renderPredictionForm(data.predictionRace, data.prediction, data.drivers) : renderClosedPredictionCard(data.nextRace, data.reviewRace)}
    ${renderQualifyingCard(mainRace)}`;

  const sessions = (mainRace?.sessions || []).filter((session) => !['qualifying', 'race'].includes(session.id));
  $('#sessions-panel').innerHTML = `
    <div class="section-heading">
      <div>
        <p class="eyebrow">TRKAĆI VIKEND</p>
        <h3 id="sessions-title">Practice i Sprint</h3>
      </div>
      ${mainRace ? `<span class="section-badge">${escapeHTML(raceDisplayName(mainRace))}</span>` : ''}
    </div>
    ${sessions.length ? `<div class="sessions-grid">${sessions.map((session) => `
      <article class="content-card session-card">
        <div class="card-heading"><h4>${escapeHTML(session.label || session.id)}</h4><span class="session-time">${formatDateTime(session.start, false)}</span></div>
        ${sessionStatusMarkup(session, {
          showTime: false,
          showGap: false
        })}
      </article>`).join('')}</div>` : '<div class="empty-card">Raspored dodatnih sesija bit će dostupan nakon sinkronizacije podataka.</div>'}`;

  renderReviewPanel(data);
  renderChampionship(data.championship);
  bindPredictionForm();
}

function renderReviewPanel(data) {
  const container = $('#review-panel');
  if (!data.reviewRace || !data.reviewPrediction) {
    container.innerHTML = data.reviewRace
      ? `<div class="empty-card"><strong>${escapeHTML(data.reviewRace.eventName || 'Posljednja utrka')}</strong> — za ovu utrku nema tvoje spremljene predikcije.</div>`
      : '';
    return;
  }

  const score = data.reviewScore;
  const scoreClass = score.total >= 0 ? 'positive' : 'negative';
  container.innerHTML = `
    <div class="section-heading review-heading">
      <div>
        <p class="eyebrow">POSLJEDNJA PREDIKCIJA</p>
        <h3>${escapeHTML(raceDisplayName(data.reviewRace))}</h3>
      </div>
      <div class="score-total ${scoreClass}">
        <span>Ukupno bodova</span>
        <strong>${score.total > 0 ? '+' : ''}${score.total}</strong>
      </div>
    </div>
    <div class="content-card review-card table-wrap">
      <table>
        <thead><tr><th>Predikcija</th><th>Vozač</th><th>Stvarna pozicija</th><th>Bodovi</th></tr></thead>
        <tbody>
          ${score.details.map((item) => `
            <tr>
              <td>${item.predictedPosition}.</td>
              <td><strong>${escapeHTML(item.driverName)}</strong>${item.teamName ? `<span class="table-subtext">${escapeHTML(item.teamName)}</span>` : ''}</td>
              <td>${item.dnf ? '<span class="dnf-badge">DNF</span>' : `${item.actualPosition}.`}</td>
              <td class="${item.points >= 0 ? 'points-positive' : 'points-negative'}">${item.points > 0 ? '+' : ''}${item.points}</td>
            </tr>`).join('')}
        </tbody>
      </table>
    </div>`;
}

function renderChampionship(championship) {
  const driverRows = championship.drivers.length
    ? championship.drivers.map((driver) => `
      <tr>
        <td>${driver.position}</td>
        <td>${driverChampionshipMarkup(driver)}</td>
        <td>${driver.wins}</td>
        <td class="points-cell">${driver.points}</td>
      </tr>
    `).join('')
    : '<tr><td colspan="4">Poredak će biti prikazan nakon uvoza rezultata utrka.</td></tr>';

  const constructorRows = championship.constructors.length
    ? championship.constructors.map((team) => `
      <tr>
        <td>${team.position}</td>
        <td>${constructorChampionshipMarkup(team)}</td>
        <td>${team.wins}</td>
        <td class="points-cell">${team.points}</td>
      </tr>
    `).join('')
    : '<tr><td colspan="4">Poredak će biti prikazan nakon uvoza rezultata utrka.</td></tr>';

  $('#championship-panel').innerHTML = `
    <div class="section-heading">
      <div>
        <p class="eyebrow">FORMULA 1</p>
        <h3 id="championship-title">Prvenstvo</h3>
      </div>
    </div>

    <div class="championship-grid">
      <article class="content-card table-wrap">
        <h4>Vozačko prvenstvo</h4>
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Vozač</th>
              <th>Pobjede</th>
              <th>Bodovi</th>
            </tr>
          </thead>
          <tbody>${driverRows}</tbody>
        </table>
      </article>

      <article class="content-card table-wrap">
        <h4>Konstruktorsko prvenstvo</h4>
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Momčad</th>
              <th>Pobjede</th>
              <th>Bodovi</th>
            </tr>
          </thead>
          <tbody>${constructorRows}</tbody>
        </table>
      </article>
    </div>
  `;
}

function bindDriverSearchPickers(form) {
  const pickers = $$('.driver-combobox', form);

  function closePicker(picker) {
    picker.classList.remove('is-open');
    $('.driver-search-input', picker)?.setAttribute('aria-expanded', 'false');
  }

  function openPicker(picker) {
    picker.classList.add('is-open');
    $('.driver-search-input', picker)?.setAttribute('aria-expanded', 'true');
  }

  function updateTakenDrivers() {
    const selectedIds = $$('.prediction-select', form)
      .map((input) => input.value)
      .filter(Boolean);

    pickers.forEach((picker) => {
      const ownValue = $('.prediction-select', picker).value;

      $$('.driver-option', picker).forEach((option) => {
        const isTakenInAnotherRow =
          selectedIds.includes(option.dataset.driverId) &&
          option.dataset.driverId !== ownValue;

        option.disabled = isTakenInAnotherRow;
        option.classList.toggle('is-taken', isTakenInAnotherRow);
      });
    });
  }

  function filterOptions(picker) {
    const input = $('.driver-search-input', picker);
    const query = normalizeDriverQuery(input.value);
    const options = $$('.driver-option', picker);
    let visibleCount = 0;

    options.forEach((option) => {
      const matches =
        !query ||
        String(option.dataset.search || '').includes(query);

      option.hidden = !matches || option.disabled;

      if (!option.hidden) {
        visibleCount += 1;
      }
    });

    $('.driver-no-results', picker)
      .classList.toggle('is-hidden', visibleCount !== 0);
  }

  function chooseDriver(picker, option) {
    const hiddenInput = $('.prediction-select', picker);
    const searchInput = $('.driver-search-input', picker);

    hiddenInput.value = option.dataset.driverId;
    searchInput.value = option.dataset.label;
    searchInput.dataset.selectedLabel = option.dataset.label;

    $$('.driver-option', picker).forEach((item) => {
      item.setAttribute(
        'aria-selected',
        item === option ? 'true' : 'false'
      );
    });

    updateTakenDrivers();
    closePicker(picker);
  }

  pickers.forEach((picker) => {
    const searchInput = $('.driver-search-input', picker);
    const hiddenInput = $('.prediction-select', picker);
    const menu = $('.driver-options', picker);

    searchInput.addEventListener('focus', () => {
      pickers.forEach((otherPicker) => {
        if (otherPicker !== picker) closePicker(otherPicker);
      });

      filterOptions(picker);
      openPicker(picker);
    });

    searchInput.addEventListener('input', () => {
      const currentText = normalizeDriverQuery(searchInput.value);
      const savedText = normalizeDriverQuery(
        searchInput.dataset.selectedLabel || ''
      );

      if (hiddenInput.value && currentText !== savedText) {
        hiddenInput.value = '';
        searchInput.dataset.selectedLabel = '';

        $$('.driver-option', picker).forEach((option) => {
          option.setAttribute('aria-selected', 'false');
        });

        updateTakenDrivers();
      }

      filterOptions(picker);
      openPicker(picker);
    });

    searchInput.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        closePicker(picker);
        return;
      }

      if (event.key === 'Enter') {
        const visibleOptions = $$('.driver-option', picker)
          .filter((option) => !option.hidden && !option.disabled);

        if (visibleOptions.length === 1) {
          event.preventDefault();
          chooseDriver(picker, visibleOptions[0]);
        }
      }
    });

    menu.addEventListener('mousedown', (event) => {
      const option = event.target.closest('.driver-option');

      if (!option || option.disabled) return;

      event.preventDefault();
      chooseDriver(picker, option);
    });

    picker.addEventListener('focusout', () => {
      window.setTimeout(() => {
        if (!picker.contains(document.activeElement)) {
          closePicker(picker);
        }
      }, 120);
    });
  });

  updateTakenDrivers();
}

function bindPredictionForm() {
  const form = $('#prediction-form');
  if (!form) return;

  bindDriverSearchPickers(form);

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const picks = $$('.prediction-select', form).map((select) => select.value);
    const message = $('#prediction-form-message');

    if (picks.some((pick) => !pick)) {
      message.textContent = 'Za svako od prvih deset mjesta odaberi vozača.';
      message.className = 'form-message error';
      return;
    }
    if (new Set(picks).size !== 10) {
      message.textContent = 'Isti vozač ne može biti odabran dva puta.';
      message.className = 'form-message error';
      return;
    }

    const submit = $('button[type="submit"]', form);
    try {
      submit.disabled = true;
      submit.textContent = 'Spremam…';
      message.textContent = '';
      await api('/api/predictions', {
        method: 'POST',
        body: JSON.stringify({ raceId: form.dataset.raceId, picks })
      });
      showToast('Predikcija je spremljena. Sretno!');
      await loadDashboard();
    } catch (error) {
      message.textContent = error.message;
      message.className = 'form-message error';
    } finally {
      submit.disabled = false;
      submit.textContent = 'Ažuriraj predikciju';
    }
  });
}

async function loadDashboard() {
  $('#dashboard-loading').classList.remove('is-hidden');
  $('#dashboard-content').classList.add('is-hidden');
  const data = await api('/api/home');
  state.dashboard = data;
  state.profile = data.profile;
  updateHeader();
  renderDashboard();
}

function updateHeader() {
  const profile = state.profile || {};
  $('#header-user-name').textContent = profile.displayName || state.user?.displayName || state.user?.email || 'Korisnik';
  $('#header-date').textContent = formatHeaderDate();
  const isAdmin = profile.role === 'admin';
  $('#admin-nav-button').classList.toggle('is-hidden', !isAdmin);
}

function renderLeaderboardTable(leaderboard, title) {
  if (!leaderboard.length) return '<div class="empty-card">Još nema korisnika na ljestvici.</div>';
  return `
    <table>
      <caption class="sr-only">${escapeHTML(title)}</caption>
      <thead><tr><th>#</th><th>Korisnik</th><th>Predikcije</th><th>Bodovi</th></tr></thead>
      <tbody>
        ${leaderboard.map((entry) => `
          <tr class="${entry.isCurrentUser ? 'current-user-row' : ''}">
            <td>${entry.position}</td>
            <td><strong>${escapeHTML(entry.displayName)}</strong>${entry.isCurrentUser ? '<span class="you-badge">Ti</span>' : ''}</td>
            <td>${entry.predictionsMade}</td>
            <td class="points-cell">${entry.totalPoints}</td>
          </tr>`).join('')}
      </tbody>
    </table>`;
}

async function loadLeaderboards() {
  const [global, myGroups] = await Promise.all([api('/api/leaderboards/global'), api('/api/groups/mine/leaderboards')]);
  $('#global-leaderboard').innerHTML = renderLeaderboardTable(global.leaderboard, 'Globalna ljestvica');
  $('#my-group-leaderboards').innerHTML = myGroups.groups.length
    ? myGroups.groups.map(({ group, leaderboard }) => `
        <article class="leaderboard-card group-leaderboard-card">
          <div class="section-heading"><div><p class="eyebrow">GRUPA</p><h3>${escapeHTML(group.name)}</h3></div><span class="section-badge">${group.memberCount || leaderboard.length} članova</span></div>
          <div class="table-wrap">${renderLeaderboardTable(leaderboard, group.name)}</div>
        </article>`).join('')
    : '<div class="empty-card">Još nisi u nijednoj grupi. Pronađi grupu i pridruži joj se.</div>';
  state.globalLoaded = true;
  await searchGroups();
}

function renderGroupCards(groups) {
  $('#group-search-results').innerHTML = groups.length
    ? groups.map((group) => `
        <article class="group-card">
          <div><p class="eyebrow">${group.memberCount || 0} ČLANOVA</p><h4>${escapeHTML(group.name)}</h4><p>${escapeHTML(group.description || 'Grupa za F1 predikcije.')}</p></div>
          <button class="button ${group.joined ? 'button-ghost' : 'button-secondary'}" type="button" data-join-group="${escapeHTML(group.id)}" ${group.joined ? 'disabled' : ''}>
            ${group.joined ? 'Pridružena' : 'Pridruži se'}
          </button>
        </article>`).join('')
    : '<div class="empty-card">Nismo pronašli grupe za taj pojam.</div>';
}

async function searchGroups() {
  const input = $('#group-search-input');
  const search = input?.value.trim() || '';
  try {
    $('#group-search-results').innerHTML = '<div class="empty-card">Tražim grupe…</div>';
    const data = await api(`/api/groups?search=${encodeURIComponent(search)}`);
    renderGroupCards(data.groups);
    state.groupsLoaded = true;
  } catch (error) {
    $('#group-search-results').innerHTML = `<div class="empty-card error-text">${escapeHTML(error.message)}</div>`;
  }
}

function trackInfo(track) {
  const circuits2026 = {
    1: {
      name: 'Albert Park Circuit',
      country: 'Australija',
      length: '5,278 km',
      description: 'Brza gradska staza oko jezera Albert Park koja kombinira duge zavoje i zone snažnog kočenja.',
      image: '/slike/albert_park.webp'
    },
    2: {
      name: 'Shanghai International Circuit',
      country: 'Kina',
      length: '5,451 km',
      description: 'Staza poznata po dugom spiralnom prvom zavoju i vrlo dugoj stražnjoj ravnici.',
      image: '/slike/shanghai.webp'
    },
    3: {
      name: 'Suzuka International Racing Course',
      country: 'Japan',
      length: '5,807 km',
      description: 'Jedinstvena staza u obliku osmice, poznata po S-zavojima, Spoon zavoju i 130R.',
      image: '/slike/suzuka.webp'
    },
    4: {
      name: 'Miami International Autodrome',
      country: 'Sjedinjene Američke Države',
      length: '5,412 km',
      description: 'Privremena staza oko Hard Rock stadiona s tehničkim srednjim sektorom i dugim ravnicama.',
      image: '/slike/miami.webp'
    },
    5: {
      name: 'Circuit Gilles-Villeneuve',
      country: 'Kanada',
      length: '4,361 km',
      description: 'Polutrajna staza na otoku Notre-Dame, poznata po dugim ravnicama i Zidu prvaka.',
      image: '/slike/villeneuve.webp'
    },
    6: {
      name: 'Circuit de Monaco',
      country: 'Monako',
      length: '3,337 km',
      description: 'Najuža i najsporija staza u kalendaru, na kojoj je preciznost važnija od čiste brzine.',
      image: '/slike/monaco.webp'
    },
    7: {
      name: 'Circuit de Barcelona-Catalunya',
      country: 'Španjolska',
      length: '4,657 km',
      description: 'Tehnički zahtjevna staza koja testira aerodinamiku, balans bolida i upravljanje gumama.',
      image: '/slike/catalunya.webp'
    },
    8: {
      name: 'Red Bull Ring',
      country: 'Austrija',
      length: '4,318 km',
      description: 'Kratka i valovita staza u Štajerskoj s nekoliko snažnih zona kočenja.',
      image: '/slike/red_bull_ring.webp'
    },
    9: {
      name: 'Silverstone Circuit',
      country: 'Ujedinjeno Kraljevstvo',
      length: '5,891 km',
      description: 'Povijesna F1 staza poznata po brzom Maggotts–Becketts–Chapel kompleksu.',
      image: '/slike/silverstone.webp'
    },
    10: {
      name: 'Circuit de Spa-Francorchamps',
      country: 'Belgija',
      length: '7,004 km',
      description: 'Najduža staza sezone, prepoznatljiva po Eau Rougeu, Raidillonu i promjenjivom vremenu.',
      image: '/slike/spa.webp'
    },
    11: {
      name: 'Hungaroring',
      country: 'Mađarska',
      length: '4,381 km',
      description: 'Zavojita staza na kojoj je pretjecanje teško, pa je kvalifikacijska pozicija posebno važna.',
      image: '/slike/hungaroring.webp'
    },
    12: {
      name: 'Circuit Zandvoort',
      country: 'Nizozemska',
      length: '4,259 km',
      description: 'Uska staza uz more s profiliranim zavojima i vrlo zahtjevnim ritmom vožnje.',
      image: '/slike/zandvoort.webp'
    },
    13: {
      name: 'Autodromo Nazionale Monza',
      country: 'Italija',
      length: '5,793 km',
      description: 'Hram brzine s dugim ravnicama, šikanama i vrlo malom razinom aerodinamičkog potiska.',
      image: '/slike/monza.webp'
    },
    14: {
      name: 'Madring',
      country: 'Španjolska',
      length: '5,474 km',
      description: 'Nova gradska staza u Madridu koja kombinira brze dijelove i tehničke zavoje.',
      image: '/slike/madrid.webp'
    },
    15: {
      name: 'Baku City Circuit',
      country: 'Azerbajdžan',
      length: '6,003 km',
      description: 'Ulična staza s dugom ravnicom i uskim dijelom kroz povijesnu jezgru Bakua.',
      image: '/slike/baku.webp'
    },
    16: {
      name: 'Marina Bay Street Circuit',
      country: 'Singapur',
      length: '4,940 km',
      description: 'Noćna ulična utrka s visokom vlagom, mnogo zavoja i velikim fizičkim opterećenjem vozača.',
      image: '/slike/marina_bay.webp'
    },
    17: {
      name: 'Circuit of the Americas',
      country: 'Sjedinjene Američke Države',
      length: '5,513 km',
      description: 'Valovita staza u Austinu s velikim usponom prema prvom zavoju i više mogućnosti pretjecanja.',
      image: '/slike/cota.webp'
    },
    18: {
      name: 'Autódromo Hermanos Rodríguez',
      country: 'Meksiko',
      length: '4,304 km',
      description: 'Staza na velikoj nadmorskoj visini, gdje su ponašanje bolida i hlađenje posebno važni.',
      image: '/slike/rodriguez.webp'
    },
    19: {
      name: 'Autódromo José Carlos Pace',
      country: 'Brazil',
      length: '4,309 km',
      description: 'Interlagos je kratka i zahtjevna staza poznata po promjenjivom vremenu i dramatičnim utrkama.',
      image: '/slike/interlagos.webp'
    },
    20: {
      name: 'Las Vegas Strip Circuit',
      country: 'Sjedinjene Američke Države',
      length: '6,201 km',
      description: 'Noćna ulična staza s dugim ravnicama, hladnim asfaltom i pogledom na Las Vegas Strip.',
      image: '/slike/las-vegas.webp'
    },
    21: {
      name: 'Lusail International Circuit',
      country: 'Katar',
      length: '5,419 km',
      description: 'Brz i protočan krug s dugim zavojima koji posebno opterećuju gume.',
      image: '/slike/losail.webp'
    },
    22: {
      name: 'Yas Marina Circuit',
      country: 'Ujedinjeni Arapski Emirati',
      length: '5,281 km',
      description: 'Noćna završnica sezone s kombinacijom ravnica, sporih zavoja i prepoznatljivog hotela uz stazu.',
      image: '/slike/yas_marina.webp'
    }
  };

  return circuits2026[Number(track.round)] || {
    name: track.location || track.eventName || 'Formula 1 staza',
    country: track.country || '—',
    length: 'Podatak nije dodan',
    description: 'Detalji staze trenutačno nisu dostupni.',
    image: ''
  };
}

function circuitSvg(seed = 0, large = false) {
  const transforms = ['rotate(-6 110 70)', 'rotate(8 110 70)', 'scale(1.02 0.94)', 'rotate(-12 110 70)'];
  return `
    <svg class="circuit-svg ${large ? 'large' : ''}" viewBox="0 0 220 140" role="img" aria-label="Stilizirani prikaz mape staze">
      <defs><linearGradient id="track-gradient-${seed}" x1="0" x2="1"><stop offset="0" stop-color="#f6f6f6"/><stop offset="1" stop-color="#e10600"/></linearGradient></defs>
      <g transform="${transforms[seed % transforms.length]}">
        <path d="M28 86 C20 38, 72 20, 113 38 C142 50, 180 22, 194 50 C209 80, 174 108, 146 94 C121 82, 97 113, 62 103 C43 98, 33 101, 28 86 Z" fill="none" stroke="#2b2b2b" stroke-width="13" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M28 86 C20 38, 72 20, 113 38 C142 50, 180 22, 194 50 C209 80, 174 108, 146 94 C121 82, 97 113, 62 103 C43 98, 33 101, 28 86 Z" fill="none" stroke="url(#track-gradient-${seed})" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
        <line x1="31" y1="73" x2="44" y2="88" stroke="#fff" stroke-width="3"/>
      </g>
    </svg>`;
}

function updateTrackDetail() {
  const layout = $('#tracks-layout');
  const selected = state.tracks.find((track) => track.id === state.selectedTrackId);

  if (!selected) return;

  const details = trackInfo(selected);
  const detail = $('.track-detail', layout);

  $$('.track-list-item', layout).forEach((button) => {
    button.classList.toggle('is-selected', button.dataset.trackId === selected.id);
  });

  detail.innerHTML = `
    <div class="track-detail-map">
      ${
        details.image
          ? `<img src="${escapeHTML(details.image)}?v=3"
                 alt="Mapa staze ${escapeHTML(details.name)}">`
          : '<p>Slika staze nije dostupna.</p>'
      }
    </div>

    <div class="track-detail-copy">
      <p class="eyebrow">RUNDA ${escapeHTML(selected.round)}</p>
      <h3>${escapeHTML(details.name)}</h3>

      <dl class="track-facts">
        <div>
          <dt>Država</dt>
          <dd>${escapeHTML(details.country)}</dd>
        </div>

        <div>
          <dt>Duljina kruga</dt>
          <dd>${escapeHTML(details.length)}</dd>
        </div>

        <div>
          <dt>Grand Prix</dt>
          <dd>${escapeHTML(selected.eventName || selected.name || '—')}</dd>
        </div>

        <div>
          <dt>Utrka</dt>
          <dd>${formatDateTime(selected.raceStart)}</dd>
        </div>
      </dl>

      <p>${escapeHTML(details.description)}</p>
    </div>
  `;
}

function renderTracks() {
  const tracks = state.tracks;
  const layout = $('#tracks-layout');

  if (!tracks.length) {
    layout.innerHTML =
      '<div class="empty-card">Staze će se prikazati kada se sinkronizira raspored sezone.</div>';
    return;
  }

  if (!state.selectedTrackId || !tracks.some((track) => track.id === state.selectedTrackId)) {
    state.selectedTrackId = tracks[0].id;
  }

  const listKey = tracks.map((track) => `${track.id}-${track.round}`).join('|');
  let list = $('.track-list', layout);

  /* Popis se stvara samo prvi put. Zato se scroll više ne vraća na vrh. */
  if (!list || list.dataset.listKey !== listKey) {
    layout.innerHTML = `
      <div class="track-list" role="list">
        ${tracks.map((track, index) => {
          const info = trackInfo(track);

          return `
            <button
              class="track-list-item"
              type="button"
              data-track-id="${escapeHTML(track.id)}"
              role="listitem"
            >
              <span class="track-round">${String(track.round).padStart(2, '0')}</span>

              <span class="track-thumb">
                ${
                  info.image
                    ? `<img src="${escapeHTML(info.image)}?v=3" alt="" loading="lazy">`
                    : circuitSvg(index)
                }
              </span>

              <span>
                <strong>${escapeHTML(info.name)}</strong>
                <small>
                  ${escapeHTML(track.country || info.country)} ·
                  ${formatDateTime(track.raceStart, false)}
                </small>
              </span>
            </button>
          `;
        }).join('')}
      </div>

      <article class="track-detail content-card"></article>
    `;

    list = $('.track-list', layout);
    list.dataset.listKey = listKey;

    /* Jedan listener za cijeli popis; ne iscrtava listu ponovno. */
    list.addEventListener('click', (event) => {
      const button = event.target.closest('[data-track-id]');

      if (!button) return;

      state.selectedTrackId = button.dataset.trackId;
      updateTrackDetail();
    });
  }

  updateTrackDetail();
}

async function loadTracks() {
  const data = await api('/api/tracks');
  state.tracks = data.tracks;
  state.tracksLoaded = true;
  renderTracks();
}

function renderAdminGroupManager(groups) {
  if (!groups.length) {
    return '<div class="empty-card">Trenutačno nema kreiranih grupa.</div>';
  }

  return groups.map((group) => `
    <article
      class="admin-group-item"
      data-admin-group-id="${escapeHTML(group.id)}"
    >
      <div class="admin-group-item-header">
        <span>${Number(group.memberCount || 0)} članova</span>
      </div>

      <label>
        Naziv grupe
        <input
          class="admin-edit-group-name"
          type="text"
          maxlength="45"
          value="${escapeHTML(group.name || '')}"
        >
      </label>

      <label>
        Opis
        <textarea
          class="admin-edit-group-description"
          maxlength="180"
          rows="3"
        >${escapeHTML(group.description || '')}</textarea>
      </label>

      <div class="admin-group-actions">
        <button
          class="button button-secondary"
          type="button"
          data-admin-group-action="save"
        >
          Spremi izmjene
        </button>

        <button
          class="button button-danger"
          type="button"
          data-admin-group-action="delete"
        >
          Obriši grupu
        </button>
      </div>
    </article>
  `).join('');
}

function renderAdmin(stats, groups) {
  const normaliseRaceLabel = (value = '') =>
      String(value).toLocaleLowerCase('hr-HR');

    /* Broj predikcija spremljenih za TEST — Catalunya Grand Prix. */
    const catalunyaTestCount = stats.predictionsByRace.reduce((total, item) => {
      const label = normaliseRaceLabel(item.label);

      const isCatalunyaTest =
        label.includes('test') &&
        label.includes('catalunya');

      return total + (isCatalunyaTest ? Number(item.count || 0) : 0);
    }, 0);

    /*
      Sakrij sve testne utrke.
      Predikcije s TEST — Catalunya Grand Prix pribroji Barcelona Grand Prixu.
    */
    const officialPredictionsByRace = stats.predictionsByRace
      .filter((item) => !normaliseRaceLabel(item.label).includes('test'))
      .map((item) => {
        const label = normaliseRaceLabel(item.label);

        const isBarcelona =
          label.includes('barcelona grand prix') ||
          label.includes('catalunya grand prix');

        if (!isBarcelona) {
          return item;
        }

        return {
          ...item,
          count: Number(item.count || 0) + catalunyaTestCount
        };
      });

    const maxPredictions = Math.max(
      ...officialPredictionsByRace.map((item) => Number(item.count || 0)),
      1
    );
  
  $('#admin-content').innerHTML = `
    <div class="admin-stat-grid">
      <article class="admin-stat"><span>Registrirani korisnici</span><strong>${stats.totals.users}</strong></article>
      <article class="admin-stat"><span>Aktivne grupe</span><strong>${stats.totals.groups}</strong></article>
      <article class="admin-stat"><span>Spremljene predikcije</span><strong>${stats.totals.predictions}</strong></article>
      <article class="admin-stat"><span>Završene utrke</span><strong>${stats.totals.completedRaces}</strong></article>
    </div>
    <div class="admin-grid">
      <article class="content-card">
        <div class="section-heading"><div><p class="eyebrow">PROMET</p><h3>Predikcije po utrci</h3></div></div>
        <div class="bar-chart">
          ${officialPredictionsByRace.map((item) => `
            <div class="bar-row"><span title="${escapeHTML(item.label)}">${escapeHTML(item.label)}</span><div class="bar-track"><i style="width:${(item.count / maxPredictions) * 100}%"></i></div><b>${item.count}</b></div>`).join('')}
        </div>
      </article>
      <article class="content-card">
        <div class="section-heading"><div><p class="eyebrow">NOVI KORISNICI</p><h3>Zadnje prijave</h3></div></div>
        <ul class="login-list">${stats.latestUsers.length ? stats.latestUsers.map((user) => `<li><strong>${escapeHTML(user.displayName || 'Korisnik')}</strong><span>${escapeHTML(user.email || '')} · ${user.lastLoginAt ? formatDateTime(user.lastLoginAt) : '—'}</span></li>`).join('') : '<li>Nema podataka.</li>'}</ul>
      </article>
      <article class="content-card admin-group-form-card">
        <div class="section-heading"><div><p class="eyebrow">NOVA GRUPA</p><h3>Kreiraj javnu grupu</h3></div></div>
        <form id="admin-create-group-form" class="admin-form" novalidate>
          <label>Naziv grupe<input id="admin-group-name" maxlength="45" required placeholder="npr. F1 Hrvatska" /></label>
          <label>Opis<textarea id="admin-group-description" maxlength="180" rows="4" placeholder="Kratko opiši kome je grupa namijenjena."></textarea></label>
          <p id="admin-group-message" class="form-message" role="status"></p>
          <button class="button button-primary" type="submit">Kreiraj grupu</button>
        </form>
      </article>

      <article class="content-card admin-group-manager-card">
        <div class="section-heading">
          <div>
            <p class="eyebrow">UPRAVLJANJE GRUPAMA</p>
            <h3>Uredi ili obriši grupu</h3>
          </div>
        </div>

        <div id="admin-groups-list" class="admin-groups-list">
          ${renderAdminGroupManager(groups)}
        </div>
      </article>
    </div>`;

  const form = $('#admin-create-group-form');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const name = $('#admin-group-name').value.trim();
    const description = $('#admin-group-description').value.trim();
    const message = $('#admin-group-message');
    if (name.length < 3) {
      message.textContent = 'Naziv mora imati najmanje 3 znaka.';
      message.className = 'form-message error';
      return;
    }
    try {
      await api('/api/admin/groups', { method: 'POST', body: JSON.stringify({ name, description }) });
      showToast('Grupa je kreirana.');
      form.reset();
      message.textContent = '';
      state.groupsLoaded = false;
      await loadLeaderboards();
    } catch (error) {
      message.textContent = error.message;
      message.className = 'form-message error';
    }
  });

    const groupsList = $('#admin-groups-list');

  groupsList.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-admin-group-action]');

    if (!button) return;

    const groupCard = button.closest('[data-admin-group-id]');

    if (!groupCard) return;

    const groupId = groupCard.dataset.adminGroupId;
    const action = button.dataset.adminGroupAction;

    const name = $('.admin-edit-group-name', groupCard).value.trim();
    const description = $('.admin-edit-group-description', groupCard).value.trim();

    try {
      if (action === 'save') {
        if (name.length < 3) {
          showToast('Naziv grupe mora imati najmanje 3 znaka.', 'error');
          return;
        }

        button.disabled = true;
        button.textContent = 'Spremam…';

        await api(`/api/admin/groups/${encodeURIComponent(groupId)}`, {
          method: 'PUT',
          body: JSON.stringify({ name, description })
        });

        showToast('Promjene grupe su spremljene.');
        await loadAdmin();
        await loadLeaderboards();
      }

      if (action === 'delete') {
        const confirmed = window.confirm(
          `Želiš li stvarno obrisati grupu "${name}"?\n\nBrisat će se i članstva svih korisnika u toj grupi.`
        );

        if (!confirmed) return;

        button.disabled = true;
        button.textContent = 'Brišem…';

        await api(`/api/admin/groups/${encodeURIComponent(groupId)}`, {
          method: 'DELETE'
        });

        showToast('Grupa je obrisana.');
        await loadAdmin();
        await loadLeaderboards();
      }
    } catch (error) {
      showToast(error.message, 'error');
      button.disabled = false;

      if (action === 'save') {
        button.textContent = 'Spremi izmjene';
      } else {
        button.textContent = 'Obriši grupu';
      }
    }
  });
}

async function loadAdmin() {
  const [stats, groupsData] = await Promise.all([
    api('/api/admin/stats'),
    api('/api/admin/groups')
  ]);

  renderAdmin(stats, groupsData.groups);
  state.adminLoaded = true;
}

async function openView(viewId) {
  setActiveView(viewId);
  try {
    if (viewId === 'leaderboards-view') await loadLeaderboards();
    if (viewId === 'tracks-view') await loadTracks();
    if (viewId === 'admin-view') await loadAdmin();
  } catch (error) {
    showToast(error.message, 'error');
  }
}

function bindStaticEvents() {
  $$('.nav-item').forEach((item) => {
    item.addEventListener('click', () => openView(item.dataset.view));
  });

  $('#group-search-button').addEventListener('click', searchGroups);
  $('#group-search-input').addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      searchGroups();
    }
  });

  $('#group-search-results').addEventListener('click', async (event) => {
    const button = event.target.closest('[data-join-group]');
    if (!button || button.disabled) return;
    try {
      button.disabled = true;
      await api(`/api/groups/${encodeURIComponent(button.dataset.joinGroup)}/join`, { method: 'POST' });
      showToast('Uspješno si se pridružila grupi.');
      await loadLeaderboards();
    } catch (error) {
      button.disabled = false;
      showToast(error.message, 'error');
    }
  });
}

async function onSignedIn(user) {
  state.user = user;
  setAppVisibility(true);
  const token = await user.getIdToken();
  const response = await fetch('/api/auth/sync', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ displayName: user.displayName || user.email?.split('@')[0] || 'Korisnik' })
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.message || 'Nije moguće sinkronizirati korisnički profil.');
  state.profile = payload.profile;
  updateHeader();
  await loadDashboard();
}

function onSignedOut() {
  state.user = null;
  state.profile = null;
  state.dashboard = null;
  state.globalLoaded = false;
  state.groupsLoaded = false;
  state.tracksLoaded = false;
  state.adminLoaded = false;
  setAppVisibility(false);
  setActiveView('predictions-view');
}

function startClock() {
  $('#header-date').textContent = formatHeaderDate();
  window.setInterval(() => {
    $('#header-date').textContent = formatHeaderDate();
  }, 60_000);
}

bindStaticEvents();
startClock();
initialiseAuth({ onSignedIn, onSignedOut });
