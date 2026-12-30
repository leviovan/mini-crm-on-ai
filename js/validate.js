// Чистые функции без DOM: правила полей, разбор суммы, форматирование денег и склонений.

export const STAGES = [
  { value: 'new', label: 'Новый' },
  { value: 'in_progress', label: 'В работе' },
  { value: 'won', label: 'Успешно' },
  { value: 'lost', label: 'Отказ' },
];
export const STAGE_VALUES = STAGES.map((stage) => stage.value);
export const LEAD_STATUS = { new: 'Новый', converted: 'Сконвертирован' };
export const NEW_COMPANY = '__new__';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^[0-9+() -]+$/;
const AMOUNT_RE = /^\d+(?:[.,]\d{1,2})?$/;
const MAX_AMOUNT = 1_000_000_000;

export const text = (value) => String(value ?? '').trim();
export const sameName = (a, b) => text(a).toLocaleLowerCase('ru-RU') === text(b).toLocaleLowerCase('ru-RU');

export function validateUser(input, users = []) {
  const name = text(input.name);
  if (!name) return { name: 'Укажите имя.' };
  if (name.length < 2 || name.length > 60) return { name: 'Имя должно содержать от 2 до 60 символов.' };
  if (users.some((user) => sameName(user.name, name))) return { name: 'Пользователь с таким именем уже есть.' };
  return {};
}

export function validateCompany(input, companies = []) {
  const name = text(input.name);
  if (!name) return { name: 'Укажите название компании.' };
  if (name.length < 2 || name.length > 80) return { name: 'Название компании должно содержать от 2 до 80 символов.' };
  if (companies.some((company) => sameName(company.name, name))) return { name: 'Компания с таким названием уже есть.' };
  return {};
}

export function validateLead(input, state) {
  const errors = {};
  const name = text(input.name);
  const phone = text(input.phone);
  const email = text(input.email);
  const companyId = input.companyId || null;
  const userId = text(input.userId);

  if (!name) errors.name = 'Укажите ФИО.';
  else if (name.length < 2 || name.length > 80) errors.name = 'ФИО должно содержать от 2 до 80 символов.';

  if (!phone && !email) {
    errors.phone = 'Укажите телефон или email.';
    errors.email = 'Укажите телефон или email.';
  } else {
    if (phone) {
      if (!PHONE_RE.test(phone)) errors.phone = 'Телефон: допустимы только цифры, +, пробелы, дефисы и скобки.';
      else {
        const digits = phone.replace(/[^0-9]/g, '').length;
        if (digits < 10 || digits > 15) errors.phone = 'В телефоне должно быть от 10 до 15 цифр.';
      }
    }
    if (email) {
      if (email.length > 120) errors.email = 'Email не должен быть длиннее 120 символов.';
      else if (!EMAIL_RE.test(email)) errors.email = 'Укажите корректный email, например name@example.com.';
    }
  }

  if (companyId !== null && !state.companies.some((company) => company.id === companyId)) {
    errors.companyId = 'Выберите компанию из списка.';
  }
  if (!userId || !state.users.some((user) => user.id === userId)) errors.userId = 'Выберите ответственного.';
  return errors;
}

// Сумма: цифры, необязательный один разделитель (запятая или точка) и 1–2 знака после него.
export function parseAmount(raw) {
  const value = text(raw);
  if (!value) return { ok: false, error: 'Укажите сумму.' };
  if (!AMOUNT_RE.test(value)) {
    return { ok: false, error: 'Введите сумму цифрами: допускается один разделитель (запятая или точка) и не более двух знаков после него.' };
  }
  const amount = Math.round(Number(value.replace(',', '.')) * 100) / 100;
  if (!(amount > 0) || amount > MAX_AMOUNT) {
    return { ok: false, error: 'Сумма должна быть больше 0 и не превышать 1 000 000 000 ₽.' };
  }
  return { ok: true, value: amount };
}

export function validateConversion(input, state) {
  const errors = {};
  const title = text(input.title);

  if (!title) errors.title = 'Укажите название сделки.';
  else if (title.length < 2 || title.length > 80) errors.title = 'Название сделки должно содержать от 2 до 80 символов.';

  const amount = parseAmount(input.amount);
  if (!amount.ok) errors.amount = amount.error;

  if (!STAGE_VALUES.includes(input.stage)) errors.stage = 'Выберите стадию из списка.';

  const choice = text(input.companyChoice);
  if (choice === NEW_COMPANY) {
    const newName = text(input.newCompanyName);
    if (!newName) errors.newCompanyName = 'Укажите название новой компании.';
    else if (newName.length < 2 || newName.length > 80) {
      errors.newCompanyName = 'Название компании должно содержать от 2 до 80 символов.';
    }
  } else if (!choice || !state.companies.some((company) => company.id === choice)) {
    errors.companyId = 'Выберите компанию из списка.';
  }

  const userId = text(input.userId);
  if (!userId || !state.users.some((user) => user.id === userId)) errors.userId = 'Выберите ответственного.';
  return errors;
}

// formatMoney(480000) → «480 000 ₽», formatMoney(150000.5) → «150 000,50 ₽», formatMoney(0) → «0 ₽».
export function formatMoney(value) {
  const cents = Math.round((Number(value) || 0) * 100);
  const abs = Math.abs(cents);
  const whole = String(Math.trunc(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  const fraction = abs % 100;
  const sign = cents < 0 ? '−' : '';
  return `${sign}${whole}${fraction ? `,${String(fraction).padStart(2, '0')}` : ''} ₽`;
}

export function pluralDeals(count) {
  const mod100 = Math.abs(count) % 100;
  const mod10 = mod100 % 10;
  if (mod100 >= 11 && mod100 <= 14) return 'сделок';
  if (mod10 === 1) return 'сделка';
  if (mod10 >= 2 && mod10 <= 4) return 'сделки';
  return 'сделок';
}
