-- 배포 때 BAZE 가 이 파일을 D1 에 적용한다. 바꿀 때는 기존 표를 지우지 말고 더하기만 한다.
CREATE TABLE IF NOT EXISTS rate_limit (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  window_start INTEGER NOT NULL
);

-- 소유자가 /admin 에서 바꾸는 값(src/content.ts 의 settings). value 는 JSON. 없으면 content.ts 의 기본값.
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT
);

-- 원소공방: 외부 화학 자료(PubChem)에서 찾은 물질. found=0 은 찾아봤지만 없던 조합(다시 묻지 않으려고 저장).
CREATE TABLE IF NOT EXISTS found_substance (
  key TEXT PRIMARY KEY,
  found INTEGER NOT NULL,
  cid INTEGER,
  name TEXT,
  formula TEXT,
  atoms TEXT,
  bonds TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

-- 원소공방: 로그인한 사람이 처음 만든 구성에 이름을 붙여 서버에 올린 '가상 물질'(실제 물질이 아니라 게임 규칙으로 만든 후보).
-- key 는 원자 구성(같은 구성은 한 번만 등록), user_id 는 로그인 계정 번호, creator 는 화면에 보이는 만든 사람 이름.
CREATE TABLE IF NOT EXISTS virtual_substance (
  key TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  creator TEXT NOT NULL,
  user_id TEXT NOT NULL,
  formula TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS virtual_substance_name ON virtual_substance (name COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS virtual_substance_user ON virtual_substance (user_id);

-- 원소공방: 랭킹용 기록(로그인한 계정마다 한 줄)과 가상 물질을 맨 처음 찾은 계정(구성마다 한 줄, 먼저 알려 온 계정이 차지).
CREATE TABLE IF NOT EXISTS rank_stat (
  user_id TEXT PRIMARY KEY,
  xp INTEGER NOT NULL DEFAULT 0,
  achieved INTEGER NOT NULL DEFAULT 0,
  discovered INTEGER NOT NULL DEFAULT 0,
  firsts INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE TABLE IF NOT EXISTS virtual_first (
  key TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX IF NOT EXISTS virtual_first_user ON virtual_first (user_id);

-- 원소공방: 플레이어 도감에서 발견된 가상 물질 구성(이름을 붙여 등록하지 않은 것 포함). 운영 화면에서 재검사·정리한다.
CREATE TABLE IF NOT EXISTS virtual_seen (
  key TEXT PRIMARY KEY,
  n INTEGER NOT NULL DEFAULT 1,
  first_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  last_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

-- 원소공방: 등록한 가상 물질이 실제 물질과 같아져서 등록이 해제됐을 때, 등록한 사람에게 남기는 알림.
-- 그 사람이 '확인'을 누르면 지운다. user_id 는 로그인 계정 번호(본인만 읽는다). 같은 사람·같은 구성은 한 번만 남긴다.
CREATE TABLE IF NOT EXISTS virtual_notice (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  key TEXT NOT NULL,
  name TEXT NOT NULL,
  creator TEXT NOT NULL,
  formula TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS virtual_notice_one ON virtual_notice (user_id, key);

-- 원소공방: 화면의 '버그 제보'로 들어온 글. 소유자가 설정 > 데이터베이스에서 읽는다.
-- kind 는 종류(screen 화면 / judge 조합 판정 / data 물질 자료 / account 로그인 / other 기타), context 는 화면 크기·브라우저·앱 버전 같은 자동 첨부 정보.
CREATE TABLE IF NOT EXISTS bug_report (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  message TEXT NOT NULL,
  contact TEXT NOT NULL DEFAULT '',
  context TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

-- 원소공방: 버그 제보에 붙인 사진. 파일 저장이 없어서 브라우저가 줄인 JPEG 를 글자(base64)로 받아 그대로 둔다(한 장 450KB 이하, 전체 60MB 까지).
-- token 은 사진을 여는 주소(/api/bug/photo/<token>)에 들어가는 긴 무작위 값이라 주소를 아는 사람만 볼 수 있다. 주소는 제보 줄의 context 맨 앞에 적힌다. size 는 바이트 수.
CREATE TABLE IF NOT EXISTS bug_photo (
  token TEXT PRIMARY KEY,
  report_id INTEGER NOT NULL,
  size INTEGER NOT NULL,
  data TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX IF NOT EXISTS bug_photo_report ON bug_photo (report_id);

-- 원소공방: 로그인한 사람의 진행 상황(해금한 원소·완료한 과제·도감·힌트). 같은 계정으로 로그인한 다른 기기에서 이어서 하려고 모든 기기가 같은 한 줄을 읽고 더한다.
-- epoch 는 '새 게임'을 한 횟수(오래된 기기의 기록이 지운 진행을 되살리지 못하게), rev 는 동시에 쓸 때 서로 덮어쓰지 않게 하는 번호.
CREATE TABLE IF NOT EXISTS user_progress (
  user_id TEXT PRIMARY KEY,
  epoch INTEGER NOT NULL DEFAULT 0,
  rev INTEGER NOT NULL DEFAULT 1,
  data TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

-- ===== v2.0.0: 운영 기능 =====
-- 모두 새 표이고 기존 표는 건드리지 않는다(배포 때마다 이 파일이 다시 돌아서 열 추가는 못 한다).

-- 원소공방: 로그인한 플레이어. player_id 는 사람이 읽는 번호(P-XXXXXXXX), 운영진이 닉네임·번호로 찾을 때 쓴다.
-- review 가 비어 있지 않으면 콘텐츠 검사에서 걸린 닉네임(기존 닉네임은 지우지 않고 운영 검토 목록에만 올린다).
CREATE TABLE IF NOT EXISTS player (
  user_id TEXT PRIMARY KEY,
  player_id TEXT NOT NULL UNIQUE,
  nickname TEXT NOT NULL DEFAULT '',
  review TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  last_seen TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX IF NOT EXISTS player_nick ON player (nickname COLLATE NOCASE);

-- 원소공방: 운영진. role 은 super 총관리자 / admin 운영 관리자 / content 콘텐츠 개발자 / qa QA 테스터.
-- 모든 운영 요청은 이 표를 그때그때 다시 읽어서 권한을 확인한다(등급을 바꾸거나 회수하면 바로 적용).
CREATE TABLE IF NOT EXISTS staff (
  user_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  role TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  invited_by TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

-- 원소공방: 운영진 초대. 링크의 비밀 값은 저장하지 않고 해시만 둔다. 7일 안에 한 번만 쓸 수 있다.
CREATE TABLE IF NOT EXISTS staff_invite (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  token_hash TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  role TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  expires_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  accepted_by TEXT NOT NULL DEFAULT '',
  accepted_at TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS staff_invite_email ON staff_invite (email);

-- 원소공방: 운영 감사 기록. 누가 언제 무엇을 했는지(플레이어 상세 조회, 제보 답변, 가상 물질 숨김·삭제, 등급 변경 …). 지우거나 고치는 길은 없다.
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  actor_id TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT NOT NULL DEFAULT '',
  detail TEXT NOT NULL DEFAULT ''
);

-- 원소공방: 버그 제보의 상태와 주인. bug_report 에는 열을 더할 수 없어서 따로 둔다(줄이 없으면 접수 상태·주인 없음).
-- user_id 는 로그인해서 낸 제보의 주인, code_hash 는 로그인 없이 낸 제보를 다시 열 때 쓰는 조회 코드의 해시.
-- status: new 접수 / checking 확인 중 / resolved 해결 / need_info 추가 정보 필요
CREATE TABLE IF NOT EXISTS bug_meta (
  report_id INTEGER PRIMARY KEY,
  user_id TEXT NOT NULL DEFAULT '',
  code_hash TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'new',
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX IF NOT EXISTS bug_meta_user ON bug_meta (user_id);

-- 원소공방: 제보에 오간 글. kind: reply 제보자에게 보내는 답장 / note 운영진끼리 보는 내부 메모 / follow 제보자가 덧붙인 글.
CREATE TABLE IF NOT EXISTS bug_message (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  report_id INTEGER NOT NULL,
  kind TEXT NOT NULL,
  author_id TEXT NOT NULL DEFAULT '',
  author_name TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX IF NOT EXISTS bug_message_report ON bug_message (report_id, id);

-- 원소공방: 운영진이 숨긴 등록 가상 물질(목록에서만 빠지고 지워지지는 않는다. 복구하면 다시 보인다).
CREATE TABLE IF NOT EXISTS virtual_hidden (
  key TEXT PRIMARY KEY,
  hidden_by TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  hidden_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

-- 원소공방: 가상 물질에 붙이는 짧은 설명(등록할 때 검사한다).
CREATE TABLE IF NOT EXISTS virtual_desc (
  key TEXT PRIMARY KEY,
  description TEXT NOT NULL
);

-- 원소공방: 운영 검토 목록에서 '확인했어요' 표시한 항목(kind: virtual 이름·만든 사람 / player 닉네임, ref: 키 또는 플레이어 번호).
CREATE TABLE IF NOT EXISTS review_ack (
  kind TEXT NOT NULL,
  ref TEXT NOT NULL,
  acked_by TEXT NOT NULL,
  acked_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  PRIMARY KEY (kind, ref)
);

CREATE TABLE IF NOT EXISTS site_status (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  notice TEXT NOT NULL DEFAULT '',
  notice_on INTEGER NOT NULL DEFAULT 0,
  lock_on INTEGER NOT NULL DEFAULT 0,
  lock_msg TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS site_popup (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  text TEXT NOT NULL DEFAULT '',
  rev INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS update_edit (
  version TEXT PRIMARY KEY,
  deleted INTEGER NOT NULL DEFAULT 0,
  title TEXT NOT NULL DEFAULT '',
  items TEXT NOT NULL DEFAULT '[]',
  updated_at TEXT NOT NULL DEFAULT ''
);

-- 원소공방: 플레이어 제재. kind 는 warn 경고 / limit 이용 제한(until 이 제한 끝나는 시각, 9999 로 시작하면 영구) / delete 계정 삭제 기록.
-- seen 은 경고를 플레이어가 확인했는지. revoked 는 운영진이 제한을 푼 것.
CREATE TABLE IF NOT EXISTS player_sanction (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  until TEXT NOT NULL DEFAULT '',
  by_name TEXT NOT NULL DEFAULT '',
  seen INTEGER NOT NULL DEFAULT 0,
  revoked INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX IF NOT EXISTS player_sanction_user ON player_sanction (user_id);
CREATE TABLE IF NOT EXISTS player_gone (
  user_id TEXT PRIMARY KEY,
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

-- 원소공방: 랭킹에서 이름 가리기. self 는 본인이 설정에서 고른 것, forced 는 운영진이 강제로 가린 것.
CREATE TABLE IF NOT EXISTS rank_hide (
  user_id TEXT PRIMARY KEY,
  self INTEGER NOT NULL DEFAULT 0,
  forced INTEGER NOT NULL DEFAULT 0,
  reason TEXT NOT NULL DEFAULT '',
  by_name TEXT NOT NULL DEFAULT '',
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
