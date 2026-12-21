// Owner-only Google Apps Script. Keep this project private. No web app deployment.
const diary = __DIARY_CONFIG__;
const root = 'projects/' + diary.project + '/databases/(default)/documents/vaults/' + diary.uid;
const statusPath = '/backupStatus/monthly';
const folderType = 'application/vnd.google-apps.folder';
const fileFields = 'id,name,parents,ownedByMe,shared,trashed,mimeType,appProperties,sha256Checksum,size';

// Run once. The first successful backup covers this month, including on a reinstall.
function install() {
  ScriptApp.requireAllScopes(ScriptApp.AuthMode.FULL);
  run_('install');
}

function monthlyBackup() {
  run_('backup');
}

function stop() {
  run_('stop');
}

function check_(ok) {
  if (!ok) throw new Error('Backup check failed.');
}

function firestore_(path, status) {
  const options = {
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
    followRedirects: false, muteHttpExceptions: true
  };
  if (status) {
    check_(path === statusPath);
    options.method = 'patch';
    options.contentType = 'application/json';
    options.payload = JSON.stringify({ fields: status });
  }
  const response = UrlFetchApp.fetch('https://firestore.googleapis.com/v1/' + root + path, options);
  if (!status && path === statusPath && response.getResponseCode() === 404) return {};
  check_(response.getResponseCode() === 200);
  return JSON.parse(response.getContentText());
}

// Accept only the encrypted V1 wire format. Never export arbitrary Firestore fields.
function exact_(fields, names) {
  check_(fields && Object.keys(fields).sort().join('|') === names.slice().sort().join('|'));
  return fields;
}

function base64_(value, length) {
  const s = value.stringValue;
  check_(typeof s === 'string' && s.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(s));
  check_(length ? s.length === length : s.length >= 24);
  return s;
}

function box_(value, size, password) {
  const fields = exact_(value.mapValue.fields, password ? ['iv','data','salt'] : ['iv','data']);
  const result = { iv: base64_(fields.iv, 16), data: base64_(fields.data, size) };
  if (password) result.salt = base64_(fields.salt, 24);
  return result;
}

function snapshot_(minimum) {
  const header = firestore_('');
  const f = exact_(header.fields,
    ['version','id','archive','passwordWrappedKey','recoveryWrappedKey','proof']);
  const archive = f.archive.stringValue;
  check_(header.name === root && header.updateTime && f.version.integerValue === '1');
  check_(f.id.stringValue === diary.vault && /^[a-zA-Z0-9]{20}$/.test(archive));
  const days = '/archives/' + archive + '/days';
  const entries = [];
  const seen = new Set();
  let page = '';
  do {
    const result = firestore_(days + '?pageSize=40' + (page ? '&pageToken=' + encodeURIComponent(page) : ''));
    for (const doc of result.documents || []) {
      const item = exact_(doc.fields, ['day','iv','data']);
      const day = Number(item.day.integerValue);
      check_(Number.isSafeInteger(day) && Math.abs(day) <= 100000000 && !seen.has(day));
      check_(doc.name === root + days + '/' + day);
      seen.add(day);
      entries.push({ day, iv: base64_(item.iv, 16), data: base64_(item.data) });
    }
    page = result.nextPageToken;
  } while (page);
  // The editor commits a new header with every write. Never combine revisions.
  check_(firestore_('').updateTime === header.updateTime);
  check_(entries.length >= Math.max(1, minimum, diary.minimum));
  entries.sort((a, b) => b.day - a.day);
  return {
    version: 1, id: diary.vault, password: box_(f.passwordWrappedKey, 64, true),
    recovery: box_(f.recoveryWrappedKey, 64), proof: box_(f.proof, 24), entries
  };
}

function keepMonths_(months) {
  const sorted = months.slice().sort();
  const keep = new Set(sorted.slice(-12));
  let year = '';
  for (const month of sorted) {
    if (year !== month.slice(0, 4)) keep.add(month);
    year = month.slice(0, 4);
  }
  return keep;
}

function privateFile_(file, job) {
  return file.ownedByMe && !file.shared && !file.trashed &&
    file.appProperties && file.appProperties.diaryJob === job;
}

function matches_(file, folder, job, month) {
  return privateFile_(file, job) && file.parents && file.parents.length === 1 &&
    file.parents[0] === folder && file.name === month + '.enc' &&
    file.appProperties.month === month && file.mimeType === 'application/octet-stream' &&
    !!file.sha256Checksum && file.sha256Checksum === file.appProperties.digest;
}

function folder_(props, job) {
  const id = props.getProperty('folder');
  const folder = id ? Drive.Files.get(id, { fields: fileFields }) : Drive.Files.create({
    name: 'Private Diary', mimeType: folderType, appProperties: { diaryJob: job }
  }, null, { fields: fileFields });
  check_(privateFile_(folder, job) && folder.mimeType === folderType && /^[\w-]+$/.test(folder.id));
  if (!id) props.setProperty('folder', folder.id);
  return folder.id;
}

function managedFiles_(folder, job) {
  const files = new Map();
  let pageToken;
  do {
    const page = Drive.Files.list({
      q: "'" + folder + "' in parents and trashed = false and appProperties has { key='diaryJob' and value='" + job + "' }",
      fields: 'nextPageToken,incompleteSearch,files(' + fileFields + ')',
      spaces: 'drive', pageToken, pageSize: 100
    });
    check_(!page.incompleteSearch);
    for (const file of page.files || []) {
      const month = file.appProperties && file.appProperties.month;
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || !matches_(file, folder, job, month)) continue;
      check_(!files.has(month));
      files.set(month, file);
    }
    pageToken = page.nextPageToken;
  } while (pageToken);
  return files;
}

function save_(props, folder, job, month) {
  const snapshot = snapshot_(Number(props.getProperty('minimum') || 0));
  const name = month + '.enc';
  const blob = Utilities.newBlob(JSON.stringify(snapshot), 'application/octet-stream', name);
  const bytes = blob.getBytes();
  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, bytes)
    .map(b => ('0' + (b & 255).toString(16)).slice(-2)).join('');
  const uploaded = Drive.Files.create({
    name, parents: [folder], mimeType: 'application/octet-stream',
    appProperties: { diaryJob: job, month, digest }
  }, blob, { fields: 'id' });
  const file = Drive.Files.get(uploaded.id, { fields: fileFields });
  check_(matches_(file, folder, job, month) && file.sha256Checksum === digest &&
    Number(file.size) === bytes.length);
  props.setProperty('minimum', String(snapshot.entries.length));
  return file;
}

function trim_(files, folder, job) {
  const keep = keepMonths_(Array.from(files.keys()));
  for (const [month, original] of files) {
    if (keep.has(month)) continue;
    const file = Drive.Files.get(original.id, { fields: fileFields });
    if (matches_(file, folder, job, month) && original.sha256Checksum === file.sha256Checksum) {
      Drive.Files.update({ trashed: true }, file.id, null, { fields: 'id' });
    }
  }
}

function run_(mode) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  let stage = 'account or permissions';
  let report;
  try {
    check_(Session.getEffectiveUser().getEmail() === diary.owner);
    const props = PropertiesService.getScriptProperties();
    const job = props.getProperty('job') || Utilities.getUuid();
    props.setProperty('job', job);
    const previous = firestore_(statusPath).fields || {};
    check_(!previous.job || previous.job.stringValue === job || previous.state.stringValue === 'stopped');
    let last = previous.lastSuccess;
    const triggers = ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'monthlyBackup');
    const zone = Session.getScriptTimeZone();
    report = state => firestore_(statusPath, {
      job: { stringValue: job }, state: { stringValue: state }, zone: { stringValue: zone },
      ...(last ? { lastSuccess: last } : {})
    });
    if (mode === 'stop') {
      for (const trigger of triggers) ScriptApp.deleteTrigger(trigger);
      report('stopped');
      return;
    }
    stage = 'monthly trigger';
    if (mode === 'install' && !triggers.length) {
      ScriptApp.newTrigger('monthlyBackup').timeBased().onMonthDay(1).atHour(3).inTimezone(zone).create();
    } else {
      check_(triggers.length === 1);
    }
    stage = 'private backup folder';
    const folder = folder_(props, job);
    const month = Utilities.formatDate(new Date(), zone, 'yyyy-MM');
    const files = managedFiles_(folder, job);
    check_(Array.from(files.keys()).every(m => m <= month));
    if (!files.has(month)) {
      stage = 'encrypted copy or Drive verification';
      files.set(month, save_(props, folder, job, month));
    }
    const current = files.get(month);
    const confirmed = Drive.Files.get(current.id, { fields: fileFields + ',createdTime' });
    check_(matches_(confirmed, folder, job, month) && confirmed.sha256Checksum === current.sha256Checksum);
    last = { timestampValue: confirmed.createdTime };
    stage = 'retention';
    trim_(files, folder, job);
    stage = 'status update';
    report('active');
  } catch {
    // Trigger failure notices must never include server responses or diary contents.
    try { if (report) report('failed'); } catch {}
    throw new Error('Monthly diary backup needs attention. Check ' + stage + ' and run install again.');
  } finally {
    lock.releaseLock();
  }
}
