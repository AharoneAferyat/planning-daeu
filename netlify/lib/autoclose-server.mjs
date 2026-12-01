// Clôture automatique des sondages à leur date limite, côté serveur (toutes les heures),
// même si personne n'ouvre le site. Même logique que le site (src/autoclose.js).
import { autoExtra, autoPick, dueAutoClose, sessionFromPoll } from '../../src/autoclose.js';
import { spotInfo } from '../../src/spots.js';
import { adminDb, handleEvent } from './send.mjs';

const dayShort = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(Date.UTC(y, m - 1, d))); };
const hm = (m) => (m >= 1440 || m === 0 ? '00h' : `${Math.floor(m / 60)}h${m % 60 ? String(m % 60).padStart(2, '0') : ''}`);

export async function runAutoClose(now = Date.now()) {
  const db = adminDb();
  const snap = await db.collection('polls').where('status', '==', 'open').get();
  const done = [];
  for (const d of snap.docs) {
    const poll = { id: d.id, ...d.data() };
    if (!dueAutoClose(poll, now)) continue;
    // Verrou partagé avec le site (autoClaim, 2 min)
    const ok = await db.runTransaction(async (tx) => {
      const x = (await tx.get(d.ref)).data();
      if (!x || x.status !== 'open' || !x.autoClose || x.autoSkipped) return false;
      if (x.autoClaim && Date.now() - x.autoClaim < 120000) return false;
      tx.update(d.ref, { autoClaim: Date.now() });
      return true;
    });
    if (!ok) continue;
    const opt = autoPick(poll, now);
    if (!opt) {
      await d.ref.update({ autoSkipped: Date.now() });
      await db.collection('logs').add({ type: 'poll_close', actor: 'Automatique', target: poll.title, details: { info: 'date limite passée, aucune date à venir avec des « Oui » : pas de séance créée' }, ua: 'serveur', at: new Date() });
      done.push({ poll: poll.title, session: null });
      continue;
    }
    let sp = null;
    if (poll.spotId) { const s = await db.collection('spots').doc(poll.spotId).get(); if (s.exists) sp = { id: s.id, ...s.data() }; }
    const fields = sessionFromPoll(poll, opt, autoExtra(poll, sp ? spotInfo(sp) : null));
    const sRef = await db.collection('sessions').add({ ...fields, createdAt: new Date() });
    await d.ref.update({ status: 'closed', finalOptionId: opt.id, sessionId: sRef.id, closedAt: new Date(), autoClosed: true });
    await db.collection('logs').add({ type: 'poll_close', actor: 'Automatique (date limite)', target: poll.title, details: { date: `${dayShort(opt.date)} ${hm(opt.s)}–${hm(opt.e)}`, inscrits: fields.attendees.length, attente: fields.waitlist.length, places: fields.max || 'illimité' }, ua: 'serveur', at: new Date() });
    try { await handleEvent('created', sRef.id); } catch (e) { console.error('mail', e.message); }
    done.push({ poll: poll.title, session: sRef.id });
  }
  return done;
}
