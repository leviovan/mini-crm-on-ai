// Точка входа: hash-роутер, рендер четырёх разделов, диалоги, уведомления, обработчики.
import * as store from './store.js';
import {
  STAGES, NEW_COMPANY, LEAD_STATUS, validateLead, validateConversion, formatMoney, pluralDeals,
} from './validate.js';

const SAVE_ERROR = 'Не удалось сохранить данные. Изменения не применены.';
const ORDER = ['leads', 'companies', 'deals', 'users'];
const main = document.getElementById('main');
const modal = document.getElementById('modal');
const modalTitle = document.getElementById('modal-title');
const modalContent = document.getElementById('modal-content');
const statusSlot = document.getElementById('toast-status');
const alertSlot = document.getElementById('toast-alert');

let currentRoute = 'leads';
let lastFocus = null;
const timers = {};

/* ---------- DOM-хелперы: только безопасные API (textContent, value, Option) ---------- */

function h(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key === 'value') node.value = value;
    else node.setAttribute(key, value === true ? '' : value);
  }
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child.nodeType ? child : String(child));
  }
  return node;
}

// id задаётся только полям форм (у stage-select в списке сделок id нет, чтобы не дублировать id в документе).
function selectField(id, options, value, attrs = {}) {
  const select = h('select', { ...(id ? { id, name: id } : {}), ...attrs });
  for (const [optionValue, label] of options) select.append(new Option(label, optionValue));
  select.value = value;
  return select;
}

function field(id, label, control, required = false) {
  return h('div', { class: 'field', id: `${id}-field` },
    h('label', { for: id }, label, required ? h('span', { class: 'req', 'aria-hidden': 'true' }, ' *') : null),
    control,
    h('p', { class: 'field__error', id: `${id}-error` }));
}

function addButton(label, focusKey, open) {
  return h('button', { type: 'button', class: 'btn btn--primary', 'data-focus-key': focusKey, onclick: (event) => open(event.currentTarget) }, label);
}

function emptyState(title, hint, card = false) {
  return h('div', { class: card ? 'card empty' : 'empty' },
    h('p', { class: 'empty__title' }, title), hint ? h('p', { class: 'empty__hint' }, hint) : null);
}

function view(title, action, ...content) {
  return h('section', { class: 'view', 'aria-labelledby': 'page-title' },
    h('div', { class: 'view__head' }, h('h1', { id: 'page-title', tabindex: '-1' }, title), action),
    ...content);
}

function makeTable(columns, rows) {
  const head = h('thead', {}, h('tr', {}, ...columns.map((col) => h('th', { scope: 'col', class: col.num ? 'num' : null }, col.label))));
  const body = h('tbody', {}, ...rows.map((cells) => h('tr', {}, ...cells.map((content, index) => {
    const col = columns[index];
    const cls = [col.num ? 'num' : '', col.actions ? 'cell-actions' : ''].filter(Boolean).join(' ');
    return h('td', { 'data-label': col.label, class: cls || null }, col.actions ? content : h('div', { class: 'cell' }, content));
  }))));
  return h('table', { class: 'table' }, head, body);
}

function dataTable(columns, rows) {
  return h('div', { class: 'card card--table' }, makeTable(columns, rows));
}

/* ---------- Уведомления и диалоги ---------- */

function notify(kind, message) {
  const slot = kind === 'error' ? alertSlot : statusSlot;
  clearTimeout(timers[kind]);
  slot.textContent = message;
  timers[kind] = setTimeout(() => { slot.textContent = ''; }, kind === 'error' ? 12000 : 10000);
}

function openDialog(title, content, initialFocus, trigger) {
  lastFocus = trigger || null;
  modalTitle.textContent = title;
  modalContent.replaceChildren(...content);
  modal.showModal();
  (initialFocus || modalContent.querySelector('input, select, button'))?.focus();
}

function onModalClose() {
  if (modal.open) return; // закрытие старого диалога не должно перехватывать фокус у нового
  modalTitle.textContent = ''; // закрытый диалог не хранит старую форму и её кнопки в DOM
  modalContent.replaceChildren();
  const trigger = lastFocus;
  lastFocus = null;
  let target = null;
  if (trigger?.isConnected) target = trigger;
  else if (trigger?.dataset.focusKey) target = main.querySelector(`[data-focus-key="${trigger.dataset.focusKey}"]`);
  (target || main.querySelector('h1'))?.focus({ preventScroll: true });
}

// Явная циклическая ловушка фокуса внутри открытого диалога (в дополнение к нативной инертности фона).
function trapFocus(event) {
  if (event.key !== 'Tab' || !modal.open) return;
  const focusable = [...modal.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), [href], [tabindex]:not([tabindex="-1"])')]
    .filter((el) => !el.hidden && el.offsetParent !== null);
  if (!focusable.length) return;
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  const inside = modal.contains(document.activeElement);
  if (event.shiftKey && (!inside || document.activeElement === first)) { event.preventDefault(); last.focus(); }
  else if (!event.shiftKey && (!inside || document.activeElement === last)) { event.preventDefault(); first.focus(); }
}

function clearErrors(form) {
  for (const box of form.querySelectorAll('.field__error')) box.textContent = '';
  for (const control of form.querySelectorAll('[aria-invalid]')) {
    control.removeAttribute('aria-invalid');
    control.removeAttribute('aria-describedby');
  }
}

function showErrors(form, errors) {
  clearErrors(form);
  let first = null;
  for (const [key, message] of Object.entries(errors)) {
    const control = form.elements.namedItem(key);
    const box = form.querySelector(`#${key}-error`);
    if (!control || !box) continue;
    control.setAttribute('aria-invalid', 'true');
    control.setAttribute('aria-describedby', `${key}-error`);
    box.textContent = message;
    first ||= control;
  }
  first?.focus();
}

function clearFieldError(control, key) {
  control.removeAttribute('aria-invalid');
  control.removeAttribute('aria-describedby');
  const box = modalContent.querySelector(`#${key}-error`);
  if (box) box.textContent = '';
}

// Форма в диалоге: novalidate, перехват submit, защита от двойной отправки, «Отмена» ничего не меняет.
function createForm(fields, submitLabel, onSubmit) {
  const submitBtn = h('button', { type: 'submit', class: 'btn btn--primary' }, submitLabel);
  const cancelBtn = h('button', { type: 'button', class: 'btn btn--secondary', onclick: () => modal.close() }, 'Отмена');
  const form = h('form', { class: 'form', novalidate: true, autocomplete: 'off' }, ...fields,
    h('div', { class: 'form__actions' }, cancelBtn, submitBtn));
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (submitBtn.disabled) return;
    submitBtn.disabled = true;
    onSubmit(form);
    if (modal.open) submitBtn.disabled = false;
  });
  return form;
}

function handleResult(result, form, okMessage) {
  if (result.ok) {
    modal.close();
    notify('ok', okMessage);
    refresh();
  } else if (result.saveError) {
    modal.close();
    notify('error', SAVE_ERROR);
    refresh();
  } else {
    showErrors(form, result.errors || {});
  }
}

/* ---------- Экраны ---------- */

function leadsView(state) {
  const columns = [{ label: 'Лид' }, { label: 'Компания' }, { label: 'Контакты' }, { label: 'Статус' }, { label: 'Ответственный' }, { label: 'Действия', actions: true }];
  const rows = state.leads.map((lead) => {
    const company = state.companies.find((item) => item.id === lead.companyId);
    const owner = state.users.find((item) => item.id === lead.userId);
    const contacts = [h('span', { class: 'contact' }, lead.phone || '—'), h('span', { class: 'contact' }, lead.email || '—')];
    const action = lead.status === 'new'
      ? h('button', { type: 'button', class: 'btn btn--secondary btn--row', onclick: (event) => openConvertDialog(lead, event.currentTarget) }, 'В сделку')
      : '—';
    return [
      h('strong', {}, lead.name),
      company ? company.name : '—',
      contacts,
      h('span', { class: `badge badge--${lead.status}` }, LEAD_STATUS[lead.status] || lead.status),
      owner ? owner.name : '—',
      action,
    ];
  });
  return view('Лиды', addButton('Добавить лид', 'add-lead', openLeadDialog),
    state.leads.length ? dataTable(columns, rows) : emptyState('Лидов пока нет', null, true));
}

function companiesView(state) {
  const columns = [{ label: 'Компания' }, { label: 'Сделок', num: true }, { label: 'Сумма сделок', num: true }];
  const rows = state.companies.map((company) => {
    const deals = state.deals.filter((deal) => deal.companyId === company.id);
    return [h('strong', {}, company.name), String(deals.length), formatMoney(deals.reduce((sum, deal) => sum + deal.amount, 0))];
  });
  return view('Компании', addButton('Добавить компанию', 'add-company', openCompanyDialog),
    state.companies.length ? dataTable(columns, rows) : emptyState('Компаний пока нет', null, true));
}

function usersView(state) {
  const columns = [{ label: 'Пользователь' }, { label: 'Лидов', num: true }, { label: 'Сделок', num: true }];
  const rows = state.users.map((user) => [
    h('strong', {}, user.name),
    String(state.leads.filter((lead) => lead.userId === user.id).length),
    String(state.deals.filter((deal) => deal.userId === user.id).length),
  ]);
  return view('Пользователи', addButton('Добавить пользователя', 'add-user', openUserDialog),
    state.users.length ? dataTable(columns, rows) : emptyState('Пользователей пока нет', null, true));
}

function dealsView(state) {
  const columns = [{ label: 'Сделка' }, { label: 'Стадия' }, { label: 'Сумма', num: true }, { label: 'Ответственный' }, { label: 'Лид-источник' }];
  const groups = state.companies.map((company) => {
    const deals = state.deals.filter((deal) => deal.companyId === company.id);
    const total = formatMoney(deals.reduce((sum, deal) => sum + deal.amount, 0));
    const summary = `${deals.length} ${pluralDeals(deals.length)} · ${total}`;
    const rows = deals.map((deal) => {
      const stage = selectField(null, STAGES.map((item) => [item.value, item.label]), deal.stage, {
        class: 'stage-select', 'data-deal-id': deal.id, 'aria-label': `Стадия сделки: ${deal.title}`,
      });
      stage.addEventListener('change', () => changeStage(deal.id, stage.value));
      const owner = state.users.find((item) => item.id === deal.userId);
      const lead = state.leads.find((item) => item.id === deal.leadId);
      return [h('strong', {}, deal.title), stage, formatMoney(deal.amount), owner ? owner.name : '—', lead ? lead.name : '—'];
    });
    const body = deals.length
      ? h('div', { class: 'group__body' }, makeTable(columns, rows))
      : h('div', { class: 'group__body' }, emptyState('Сделок пока нет', 'Сделка создаётся из лида в разделе «Лиды».'));
    return h('section', { class: 'group', 'aria-labelledby': `group-${company.id}` },
      h('div', { class: 'group__head' }, h('h2', { id: `group-${company.id}` }, company.name), h('p', { class: 'group__summary' }, summary)),
      body);
  });
  return view('Сделки', null, ...(state.companies.length ? groups : [emptyState('Сделок пока нет', null, true)]));
}

const VIEWS = { leads: leadsView, companies: companiesView, deals: dealsView, users: usersView };

function changeStage(dealId, stage) {
  const result = store.setDealStage(dealId, stage);
  if (!result.ok) notify('error', result.saveError ? SAVE_ERROR : (result.errors?.stage || SAVE_ERROR));
  refresh(); // при ошибке список возвращается к прежней стадии из состояния
  main.querySelector(`select[data-deal-id="${dealId}"]`)?.focus();
}

/* ---------- Диалоги добавления и конвертации ---------- */

function openLeadDialog(trigger) {
  const state = store.getState();
  const name = h('input', { id: 'name', name: 'name', type: 'text', required: true });
  const phone = h('input', { id: 'phone', name: 'phone', type: 'tel' });
  const email = h('input', { id: 'email', name: 'email', type: 'email' });
  const company = selectField('companyId', [['', 'Без компании'], ...state.companies.map((item) => [item.id, item.name])], '');
  const owner = selectField('userId', [['', 'Выберите ответственного'], ...state.users.map((item) => [item.id, item.name])], '');
  const form = createForm([
    field('name', 'ФИО', name, true),
    field('phone', 'Телефон', phone),
    field('email', 'Email', email),
    field('companyId', 'Компания', company),
    field('userId', 'Ответственный', owner, true),
  ], 'Добавить', (dialogForm) => {
    const input = { name: name.value, phone: phone.value, email: email.value, companyId: company.value, userId: owner.value };
    const errors = validateLead(input, store.getState());
    if (Object.keys(errors).length) showErrors(dialogForm, errors);
    else handleResult(store.addLead(input), dialogForm, 'Лид добавлен.');
  });
  openDialog('Новый лид', [form], name, trigger);
}

function openCompanyDialog(trigger) {
  const name = h('input', { id: 'name', name: 'name', type: 'text', required: true });
  const form = createForm([field('name', 'Название', name, true)], 'Добавить', (dialogForm) => {
    handleResult(store.addCompany(name.value), dialogForm, 'Компания добавлена.');
  });
  openDialog('Новая компания', [form], name, trigger);
}

function openUserDialog(trigger) {
  const name = h('input', { id: 'name', name: 'name', type: 'text', required: true });
  const form = createForm([field('name', 'Имя', name, true)], 'Добавить', (dialogForm) => {
    handleResult(store.addUser(name.value), dialogForm, 'Пользователь добавлен.');
  });
  openDialog('Новый пользователь', [form], name, trigger);
}

function openConvertDialog(lead, trigger) {
  const state = store.getState();
  const title = h('input', { id: 'title', name: 'title', type: 'text', required: true, value: `Сделка: ${lead.name}` });
  const amount = h('input', { id: 'amount', name: 'amount', type: 'text', inputmode: 'decimal', required: true });
  const stage = selectField('stage', STAGES.map((item) => [item.value, item.label]), 'new');
  const company = selectField('companyId',
    [...state.companies.map((item) => [item.id, item.name]), [NEW_COMPANY, 'Новая компания…']],
    lead.companyId || NEW_COMPANY);
  const newCompanyName = h('input', { id: 'newCompanyName', name: 'newCompanyName', type: 'text' });
  const newCompanyField = field('newCompanyName', 'Название новой компании', newCompanyName, true);
  const owner = selectField('userId', [['', 'Выберите ответственного'], ...state.users.map((item) => [item.id, item.name])], lead.userId || '');
  const syncNewCompany = () => {
    const isNew = company.value === NEW_COMPANY;
    newCompanyField.hidden = !isNew;
    newCompanyName.required = isNew;
    if (!isNew) clearFieldError(newCompanyName, 'newCompanyName');
  };
  syncNewCompany();
  company.addEventListener('change', syncNewCompany);

  const form = createForm([
    field('title', 'Название сделки', title, true),
    field('amount', 'Сумма, ₽', amount, true),
    field('stage', 'Стадия', stage, true),
    field('companyId', 'Компания', company, true),
    newCompanyField,
    field('userId', 'Ответственный', owner, true),
  ], 'Создать сделку', (dialogForm) => {
    const input = {
      leadId: lead.id, title: title.value, amount: amount.value, stage: stage.value,
      companyChoice: company.value, newCompanyName: newCompanyName.value, userId: owner.value,
    };
    const errors = validateConversion(input, store.getState());
    if (Object.keys(errors).length) showErrors(dialogForm, errors);
    else handleResult(store.convertLead(input), dialogForm, 'Сделка создана');
  });
  openDialog('Создание сделки из лида', [form], title, trigger);
}

function openResetDialog(trigger) {
  const cancel = h('button', { type: 'button', class: 'btn btn--secondary', onclick: () => modal.close() }, 'Отмена');
  const confirm = h('button', { type: 'button', class: 'btn btn--danger', onclick: () => {
    const result = store.resetDemo();
    modal.close();
    if (!result.ok) {
      notify('error', SAVE_ERROR);
      refresh();
      return;
    }
    notify('ok', 'Демо-данные восстановлены.');
    if (currentRoute === 'leads') {
      refresh();
      main.querySelector('h1')?.focus();
    } else {
      location.hash = '#/leads';
    }
  } }, 'Сбросить');
  openDialog('Сбросить демо-данные?', [
    h('p', {}, 'Все добавленные записи будут заменены демо-набором.'),
    h('div', { class: 'form__actions' }, cancel, confirm),
  ], cancel, trigger);
}

/* ---------- Маршрутизация ---------- */

function parseRoute() {
  const match = /^#\/([a-z]+)$/.exec(location.hash);
  return match && ORDER.includes(match[1]) ? match[1] : null;
}

function renderSection(routeName, moveFocus) {
  currentRoute = routeName;
  for (const link of document.querySelectorAll('.nav a[data-route]')) {
    if (link.dataset.route === routeName) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  main.replaceChildren(VIEWS[routeName](store.getState()));
  if (moveFocus) {
    window.scrollTo(0, 0);
    main.querySelector('h1')?.focus({ preventScroll: true });
  }
}

function refresh() {
  renderSection(currentRoute, false);
}

function route() {
  let next = parseRoute();
  if (!next) {
    history.replaceState(null, '', '#/leads'); // пустой или неизвестный hash → «Лиды»
    next = 'leads';
  }
  renderSection(next, true);
}

/* ---------- Запуск ---------- */

const boot = store.initStore();
route();
if (boot.notice) notify('error', boot.notice);
if (boot.saveError) notify('error', SAVE_ERROR);
document.getElementById('reset-btn').addEventListener('click', (event) => openResetDialog(event.currentTarget));
modal.addEventListener('close', onModalClose);
modal.addEventListener('keydown', trapFocus);
window.addEventListener('hashchange', route);
