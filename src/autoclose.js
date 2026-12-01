// Date limite des sondages : heure précise + création automatique de la séance
import { hiddenId } from './testmode';
import { fmt, fmtDay, parseIso, toMin } from './utils';
import { splitPlaces, yesByMode, yesOrder } from './places';

export function scoreOf(poll, optId) {
  let yes = 0, maybe = 0, no = 0;
  for (const [id, v] of Object.entries(poll.votes || {})) {
    if (hiddenId(id)) continue;
    if (v?.[optId] === 'yes') yes++; else if (v?.[optId] === 'maybe') maybe++; else if (v?.[optId] === 'no') no++;
  }
  return { yes, maybe, no, score: yes * 2 + maybe };
}

// Moment exact de la date limite (sans heure : fin de journée)
export function deadlineAt(p) {
  if (!p?.deadline) return null;
  const d = parseIso(p.deadline);
  const m = p.deadlineTime ? toMin(p.deadlineTime) : 1439;
  d.setHours(0, m, 0, 0);
  return d.getTime();
}
export const deadlinePassed = (p) => { const t = deadlineAt(p); return !!t && t <= Date.now(); };
export const deadlineLabel = (p, day = (iso) => fmtDay(iso, { weekday: 'short', day: 'numeric', month: 'short' })) =>
  p?.deadline ? `${day(p.deadline)}${p.deadlineTime ? ` à ${fmt(toMin(p.deadlineTime))}` : ''}` : '';

const optStart = (o) => { const d = parseIso(o.date); d.setHours(0, o.s || 0, 0, 0); return d.getTime(); };

// Date retenue automatiquement : le plus de « Oui » (puis de « Peut-être »), à égalité la plus proche ; seulement des dates à venir
export function autoPick(poll, now = Date.now()) {
  const opts = (poll.options || []).filter((o) => optStart(o) > now)
    .map((o) => ({ o, sc: scoreOf(poll, o.id) }))
    .filter((x) => x.sc.yes > 0)
    .sort((a, b) => b.sc.score - a.sc.score || optStart(a.o) - optStart(b.o));
  return opts[0]?.o || null;
}
// Sondage à clôturer automatiquement maintenant ?
// Seulement dans les 48 h qui suivent la date limite : un vieux sondage oublié ne crée pas une séance (ni des mails) par surprise
export const dueAutoClose = (p, now = Date.now()) => p.status === 'open' && p.autoClose && !p.autoSkipped && deadlineAt(p) && deadlineAt(p) <= now && now - deadlineAt(p) < 48 * 3600000;

// ---------- Création de la séance (partagé : site et tâche automatique du serveur) ----------
const needsPlace = (f) => f !== 'visio';
const needsVisio = (f) => f !== 'presentiel';
export const infoFilled = (format, v) => (!needsPlace(format) || (v?.place || '').trim()) && (!needsVisio(format) || (v?.visio || '').trim());
export function infoDataOf(format, v) {
  const info = { place: needsPlace(format) ? (v.place || '').trim() : '', visio: needsVisio(format) ? (v.visio || '').trim() : '', note: (v.note || '').trim() };
  return info.place || info.visio || info.note ? { info, infoVersion: 1, infoAt: new Date() } : {};
}
// Réglages d'une clôture automatique (infos préparées, spot choisi)
export function autoExtra(poll, spotInfoValue) {
  const format = poll.format || 'hybride';
  const prepared = { ...(spotInfoValue || { place: poll.place || '' }), ...(poll.sessionInfo || {}) };
  return { format, notify: true, auto: true, spotId: poll.spotId || null, infoData: infoDataOf(format, prepared), needsInfo: !infoFilled(format, prepared) };
}
// Champs de la séance créée depuis un sondage (sans la date de création)
export function sessionFromPoll(poll, option, extra = {}) {
  const max = Number(poll.max) || null;
  const min = Number(poll.min) || null;
  const format = extra.format || poll.format || 'hybride';
  const byMode = format === 'hybride' ? yesByMode(poll, option.id) : { pres: yesOrder(poll, option.id), visio: [] };
  const split = splitPlaces(byMode.pres, max);
  const attendees = [...split.inn, ...byMode.visio];
  const waitlist = split.wait;
  const modes = Object.fromEntries(byMode.visio.map((id) => [id, 'visio']));
  const maybes = Object.keys(poll.votes || {}).filter((id) => poll.votes[id]?.[option.id] === 'maybe');
  return {
    title: poll.title, date: option.date, s: option.s, e: option.e,
    format, modes, place: extra.place ?? poll.place ?? '', note: poll.description || '',
    notify: extra.notify !== false,
    mailReminders: poll.mailReminders !== false,
    ...(extra.infoData || {}),
    ...(extra.needsInfo ? { needsInfo: true, autoCreated: true } : extra.auto ? { autoCreated: true } : {}),
    attendees, waitlist, maybes, max, min, spotId: extra.spotId ?? poll.spotId ?? null, audience: poll.audience || [], private: !!poll.private, invite: poll.invite || null, subject: poll.subject || null, respectSchedule: poll.respectSchedule !== false, pollId: poll.id, createdBy: poll.createdBy, createdByName: poll.createdByName,
  };
}
