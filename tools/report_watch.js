#!/usr/bin/env node
if (typeof require === 'function' && typeof module !== 'undefined' && require.main === module) require('./exit_log.js').watch('tools/report_watch.js'); // failed runs -> test.js report
/**
 * tools/report_watch.js - watch the User Report inbox and show a Windows notification for a "Do this now" report from a trusted phone.
 *
 *   node tools/report_watch.js                 check every minute until Ctrl+C
 *   node tools/report_watch.js --every <sec>   another interval (15 or more)
 *   node tools/report_watch.js --once          one check, then exit
 *   node tools/report_watch.js --test          show a sample notification and exit
 *
 * It only notifies: it starts no agent, changes no code, commits and pushes nothing. Plain code, no AI.
 * One check = tools/fc2_telemetry.js pull (reports and telemetry share an inbox), then a notification for every open report that is
 * signed by a trusted phone, was sent with "Do this now" and was not announced before (tools/user_reports.js, trust <code>). Any other
 * report is only counted here in the terminal, so strangers cannot make notifications appear.
 * While the laptop sleeps or is offline nothing is lost: reports wait in the database and are announced at the next check. A
 * notification that could not be shown is tried again. Needs the same credentials as fc2_telemetry.js.
 */
'use strict';
if (process.argv.includes('--help') || process.argv.includes('-h')) require('./cli_help.js').exitWithHeaderHelp(__filename);

const path = require('path'), { spawn } = require('child_process');
const Tel = require('./fc2_telemetry.js'), Reports = require('./user_reports.js'), Report = require('../fc2/report.js');
const ROOT = path.resolve(__dirname, '..');
const TOKEN_MS = 50 * 60e3;   // an access token lasts an hour

// The texts arrive as environment variables and become XML text nodes: a report's text is never part of a command or of markup.
const TOAST = `
$ErrorActionPreference = 'Stop'
$null = [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]
$x = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02)
$t = $x.GetElementsByTagName('text')
$null = $t.Item(0).AppendChild($x.CreateTextNode($env:KB_TOAST_TITLE))
$null = $t.Item(1).AppendChild($x.CreateTextNode($env:KB_TOAST_TEXT))
$id = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe'
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($id).Show([Windows.UI.Notifications.ToastNotification]::new($x))
`;
/** Show a Windows notification (it also stays in the notification centre). Rejects when it could not be shown. */
function toast(title, text) {
	return new Promise((resolve, reject) => {
		if (process.platform !== 'win32') { reject(new Error('notifications need Windows')); return; }
		const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(TOAST, 'utf16le').toString('base64')],
			{ env: { ...process.env, KB_TOAST_TITLE: title, KB_TOAST_TEXT: text }, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'], timeout: 30000 });
		let err = '';
		p.stderr.on('data', d => { err += d; });
		p.on('error', reject);
		p.on('close', code => (code === 0 ? resolve() : reject(new Error(`the notification failed (${code}) ${err.slice(0, 200)}`))));
	});
}
/** What a notification says about a report. */
const words = r => ({ title: `Do this now · ${Report.placeLabel(r.place)}`, text: Report.cleanText(r.text).replace(/\s+/g, ' ').slice(0, 200) });

/** A watcher: check() does one round and resolves { added, shown: [ids], failed }. The access token is kept between rounds. */
function createWatcher({ repo = ROOT, fetchFn = (url, init = {}) => fetch(url, { ...init, signal: AbortSignal.timeout(20000) }), notify = toast, clock = Date.now, env = process.env } = {}) {
	let auth = null, authAt = 0;
	async function check() {
		if (!auth || clock() - authAt > TOKEN_MS) { auth = await Tel.authParam(repo, fetchFn, env); authAt = clock(); }
		let r;
		try { r = await Tel.pull({ repo, fetchFn, env, auth, now: clock() }); } catch (e) { auth = null; throw e; }   // a refused token is not used again
		const shown = [];
		let failed = null;
		for (const rep of Reports.claimUrgent(repo)) {
			const w = words(rep);
			try { await notify(w.title, w.text); shown.push(rep.id); } catch (e) { Reports.release(repo, rep.id); failed = e; }
		}
		return { added: r.reports, shown, failed };
	}
	return { check };
}

async function main(argv) {
	if (argv.includes('--test')) { await toast('Do this now · test', 'Notifications from tools/report_watch.js work.'); console.log('notification sent'); return; }
	const i = argv.indexOf('--every'), every = i >= 0 ? Number(argv[i + 1]) : 60;
	if (!(every >= 15)) throw new Error('--every needs a number of seconds, 15 or more');
	const watcher = createWatcher(), log = text => console.log(`${new Date().toLocaleTimeString()}  ${text}`);
	let problem = '';   // the same problem is printed once, not every minute
	const round = async () => {
		const r = await watcher.check();
		if (r.added) log(`${r.added} new report(s): node tools/user_reports.js`);
		for (const id of r.shown) log(`notified: ${id} (node tools/user_reports.js show ${id})`);
		if (r.failed) throw r.failed;
	};
	if (argv.includes('--once')) { await round(); log('checked'); return; }
	if (!Object.keys(Reports.load().trusted).length) log('no phone is trusted yet, so nothing will be announced (node tools/user_reports.js --help: trust)');
	log(`watching, every ${every} s (Ctrl+C stops)`);
	for (;;) {
		try { await round(); if (problem) { log('working again'); problem = ''; } } catch (e) { const m = String(e && e.message || e); if (m !== problem) { problem = m; log(`problem, still trying: ${m}`); } }
		await new Promise(res => setTimeout(res, every * 1000));
	}
}

if (require.main === module) main(process.argv.slice(2)).catch(e => { console.error(String(e && e.message || e)); process.exitCode = 1; });
module.exports = { createWatcher, words, toast };
