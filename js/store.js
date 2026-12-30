// Единственный источник истины: состояние, демо-набор, инварианты, операции и localStorage.
import {
  STAGES, STAGE_VALUES, NEW_COMPANY, validateUser, validateCompany, validateLead,
  validateConversion, parseAmount, sameName, text,
} from './validate.js';

export { STAGES };
export const STORAGE_KEY = 'mini-crm.data.v1';
export const CORRUPT_NOTICE = 'Сохранённые данные повреждены — загружен демо-набор.';

const STATUS_VALUES = ['new', 'converted'];
let state = null;

export function getState() {
  return state;
}

// Новая копия нормативного демо-набора (docs/requirements.md §7, docs/architecture.md §9).
export function demoState() {
  return {
    version: 1,
    users: [
      { id: 'u1', name: 'Анна Смирнова', createdAt: '2026-01-05T09:00:00.000Z' },
      { id: 'u2', name: 'Иван Петров', createdAt: '2026-01-05T09:05:00.000Z' },
      { id: 'u3', name: 'Мария Орлова', createdAt: '2026-01-05T09:10:00.000Z' },
    ],
    companies: [
      { id: 'c1', name: 'ООО «Альфа Логистик»', createdAt: '2026-01-06T09:00:00.000Z' },
      { id: 'c2', name: 'ООО «Бета Ритейл»', createdAt: '2026-01-06T09:05:00.000Z' },
      { id: 'c3', name: 'ООО «Гамма Энерго»', createdAt: '2026-01-06T09:10:00.000Z' },
    ],
    leads: [
      { id: 'l1', name: 'Виктор Крылов', phone: '+7 916 100-10-01', email: 'krylov@example.com', companyId: 'c1', status: 'converted', userId: 'u2', createdAt: '2026-01-07T09:00:00.000Z' },
      { id: 'l2', name: 'Ольга Морозова', phone: '+7 916 100-20-02', email: 'morozova@example.com', companyId: 'c2', status: 'converted', userId: 'u3', createdAt: '2026-01-07T09:05:00.000Z' },
      { id: 'l3', name: 'Дмитрий Соколов', phone: '+7 916 100-30-03', email: 'sokolov@example.com', companyId: 'c1', status: 'converted', userId: 'u1', createdAt: '2026-01-07T09:10:00.000Z' },
      { id: 'l4', name: 'Светлана Фомина', phone: '+7 916 100-40-04', email: 'fomina@example.com', companyId: 'c3', status: 'new', userId: 'u2', createdAt: '2026-01-07T09:15:00.000Z' },
    ],
    deals: [
      { id: 'd1', title: 'Внедрение складской логистики', amount: 480000, stage: 'in_progress', companyId: 'c1', leadId: 'l1', userId: 'u2', createdAt: '2026-01-08T09:00:00.000Z' },
      { id: 'd2', title: 'Поставка кассового оборудования', amount: 250000, stage: 'new', companyId: 'c2', leadId: 'l2', userId: 'u3', createdAt: '2026-01-08T09:05:00.000Z' },
      { id: 'd3', title: 'Развитие интернет-магазина', amount: 540000, stage: 'won', companyId: 'c1', leadId: 'l3', userId: 'u1', createdAt: '2026-01-08T09:10:00.000Z' },
    ],
  };
}

// Проверка структуры и всех инвариантов из docs/architecture.md §3.
function isValidState(data) {
  if (!data || typeof data !== 'object' || data.version !== 1) return false;
  const { users, companies, leads, deals } = data;
  if (![users, companies, leads, deals].every(Array.isArray)) return false;

  const lists = [users, companies, leads, deals];
  if (!lists.every((list) => list.every((item) => item && typeof item === 'object' && typeof item.id === 'string' && item.id))) return false;
  if (!lists.every((list) => new Set(list.map((item) => item.id)).size === list.length)) return false;

  const userIds = new Set(users.map((user) => user.id));
  const companyIds = new Set(companies.map((company) => company.id));
  const leadById = new Map(leads.map((lead) => [lead.id, lead]));
  const dealByLead = new Map();
  for (const deal of deals) {
    if (dealByLead.has(deal.leadId)) return false; // leadId сделки уникален
    dealByLead.set(deal.leadId, deal);
  }

  if (!users.every((user) => typeof user.name === 'string')) return false;
  if (!companies.every((company) => typeof company.name === 'string')) return false;

  for (const lead of leads) {
    if (typeof lead.name !== 'string' || typeof lead.phone !== 'string' || typeof lead.email !== 'string') return false;
    if (!STATUS_VALUES.includes(lead.status) || !userIds.has(lead.userId)) return false;
    if (lead.companyId !== null && !companyIds.has(lead.companyId)) return false;
    const deal = dealByLead.get(lead.id);
    if (lead.status === 'converted') {
      if (!deal || lead.companyId !== deal.companyId) return false;
    } else if (deal) return false; // «Новый» лид не может иметь сделку
  }

  for (const deal of deals) {
    if (typeof deal.title !== 'string' || !Number.isFinite(deal.amount) || deal.amount <= 0) return false;
    if (!STAGE_VALUES.includes(deal.stage) || !companyIds.has(deal.companyId) || !userIds.has(deal.userId)) return false;
    const lead = leadById.get(deal.leadId);
    if (!lead || lead.status !== 'converted' || lead.companyId !== deal.companyId) return false;
  }
  return true;
}

function readRaw() {
  try {
    return { value: localStorage.getItem(STORAGE_KEY), readable: true };
  } catch {
    return { value: null, readable: false };
  }
}

// Запись только полного нового состояния; при любой ошибке возвращает false.
function writeStorage(next) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    return true;
  } catch {
    return false;
  }
}

export function initStore() {
  const result = { notice: null, saveError: false };
  const raw = readRaw();
  if (raw.readable && raw.value !== null) {
    let parsed = null;
    try {
      parsed = JSON.parse(raw.value);
    } catch {
      parsed = null;
    }
    if (isValidState(parsed)) {
      state = parsed;
      return result;
    }
    result.notice = CORRUPT_NOTICE;
  }
  state = demoState();
  if (!writeStorage(state)) result.saveError = true;
  return result;
}

const clone = (value) => JSON.parse(JSON.stringify(value));

function nextId(items, prefix) {
  const used = new Set(items.map((item) => item.id));
  let number = items.length + 1;
  while (used.has(prefix + number)) number += 1;
  return prefix + number;
}

// Атомарная фиксация: инварианты → localStorage → память. Иначе состояние не меняется.
function commit(next) {
  if (!isValidState(next) || !writeStorage(next)) return { ok: false, saveError: true };
  state = next;
  return { ok: true };
}

export function addUser(name) {
  const errors = validateUser({ name }, state.users);
  if (Object.keys(errors).length) return { ok: false, errors };
  const next = clone(state);
  next.users.push({ id: nextId(next.users, 'u'), name: text(name), createdAt: new Date().toISOString() });
  return commit(next);
}

export function addCompany(name) {
  const errors = validateCompany({ name }, state.companies);
  if (Object.keys(errors).length) return { ok: false, errors };
  const next = clone(state);
  next.companies.push({ id: nextId(next.companies, 'c'), name: text(name), createdAt: new Date().toISOString() });
  return commit(next);
}

export function addLead(input) {
  const data = {
    name: text(input.name),
    phone: text(input.phone),
    email: text(input.email),
    companyId: input.companyId || null,
    userId: text(input.userId),
  };
  const errors = validateLead(data, state);
  if (Object.keys(errors).length) return { ok: false, errors };
  const next = clone(state);
  next.leads.push({
    id: nextId(next.leads, 'l'),
    name: data.name,
    phone: data.phone,
    email: data.email,
    companyId: data.companyId,
    status: 'new',
    userId: data.userId,
    createdAt: new Date().toISOString(),
  });
  return commit(next);
}

export function convertLead(input) {
  const lead = state.leads.find((item) => item.id === input.leadId);
  // Повторная конвертация запрещена: только «Новый» лид и только без сделки.
  if (!lead || lead.status !== 'new' || state.deals.some((deal) => deal.leadId === lead.id)) {
    return { ok: false, errors: { title: 'Не удалось создать сделку: лид уже сконвертирован или не найден.' } };
  }
  const errors = validateConversion(input, state);
  if (Object.keys(errors).length) return { ok: false, errors };

  const next = clone(state);
  const nextLead = next.leads.find((item) => item.id === lead.id);
  const now = new Date().toISOString();

  let companyId = text(input.companyChoice);
  if (companyId === NEW_COMPANY) {
    const companyName = text(input.newCompanyName);
    const existing = next.companies.find((company) => sameName(company.name, companyName));
    if (existing) {
      companyId = existing.id; // совпало с существующей (без учёта регистра) — новая не создаётся
    } else {
      companyId = nextId(next.companies, 'c');
      next.companies.push({ id: companyId, name: companyName, createdAt: now });
    }
  }

  next.deals.push({
    id: nextId(next.deals, 'd'),
    title: text(input.title),
    amount: parseAmount(input.amount).value,
    stage: input.stage,
    companyId,
    leadId: nextLead.id,
    userId: text(input.userId),
    createdAt: now,
  });
  nextLead.status = 'converted';
  nextLead.companyId = companyId;
  return commit(next);
}

export function setDealStage(dealId, stage) {
  if (!STAGE_VALUES.includes(stage)) return { ok: false, errors: { stage: 'Выберите стадию из списка.' } };
  const deal = state.deals.find((item) => item.id === dealId);
  if (!deal) return { ok: false, errors: { stage: 'Сделка не найдена.' } };
  if (deal.stage === stage) return { ok: true };
  const next = clone(state);
  next.deals.find((item) => item.id === dealId).stage = stage;
  return commit(next);
}

export function resetDemo() {
  return commit(demoState());
}
