// Toutes les heures :
// 1) clôture des sondages dont la date limite est passée (même si personne n'ouvre le site)
// 2) rappel par mail aux inscrits des séances qui commencent dans moins de 24 h
import { runAutoClose } from '../lib/autoclose-server.mjs';
import { runReminders } from '../lib/send.mjs';

export default async () => {
  try { console.log('clôtures auto :', JSON.stringify(await runAutoClose())); } catch (e) { console.error('clôture auto', e); }
  const r = await runReminders();
  console.log('rappels envoyés :', r.sent);
};

export const config = { schedule: '@hourly' };
