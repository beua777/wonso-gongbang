// 사용자가 쓰는 글(가상 물질 이름·설명, 닉네임, 개발자 표시 이름)을 저장하기 전에 검사한다.
// 화면(미리 알려 주기)과 서버(실제 차단)가 같은 규칙을 쓰도록 이 파일 하나에 둔다. 다른 모듈은 가져오지 않는다.
// 정상적인 화학 이름(황산, 시안화 수소, 사염화 탄소 …)은 통과해야 하므로, 우리말 금지어는 띄어쓰기·기호를 무시한 글에서 찾고
// 영어 금지어는 낱말 단위로만 찾는다(cumene 처럼 낱말 안에 든 글자는 걸리지 않게).

export type TextKind = "nickname" | "substance" | "creator" | "staff" | "description" | "catalog";
export type TextVerdict = { ok: true; text: string } | { ok: false; code: "format" | "profanity" | "hate" | "sexual" | "personal" | "impersonation"; message: string };

// 아래 목록은 금지어 '어간'이다. 모양을 바꿔 쓴 것(띄어쓰기, 점, 숫자 끼워 넣기)도 걸리도록 compact 글에서 찾는다.
const PROFANITY_KO = [
  "씨발", "시발", "씨팔", "시팔", "씨빨", "씹새", "씹창", "씹할", "씹년", "씹놈", "좆", "조까", "존나", "졸라게", "개새끼", "개세끼", "개색", "새끼야", "시부랄", "씨부랄", "병신", "븅신", "빙신",
  "지랄", "염병", "엠병", "미친놈", "미친년", "미친새", "또라이", "썅", "쌍놈", "쌍년", "꺼져라", "닥쳐", "뒈져", "뒤져라", "죽여버", "죽어버려", "아가리", "걸레년", "창녀", "창년", "화냥",
  "느금마", "니애미", "니엄마", "느그엄마", "애미뒤", "엠창", "패드립", "썩을", "찌질이", "한심충",
];
const HATE_KO = [
  "깜둥이", "깜씨", "짱깨", "짱꼴라", "쪽바리", "쪽발이", "왜놈", "똥남아", "흑형", "니그로", "양놈", "똥꼬충", "똥꼬", "호모새", "게이새", "레즈년", "트랜스년", "동성애자새", "장애새", "애자새", "정박아", "불구자새",
  "김치녀", "된장녀", "된장남", "한남충", "한녀충", "맘충", "틀딱", "급식충", "노인네충", "벌레충", "일베", "메갈", "워마드", "전라디언", "경상디언", "깽깽이", "홍어새", "수꼴", "좌좀", "종북새", "빨갱이",
  "한남", "한녀", "페미년", "남충", "여충", "개독", "무슬람새", "이슬람새", "기독새", "불교새", "조선족새", "외노자새", "난민새",
];
const SEXUAL_KO = [
  "섹스", "섹파", "야동", "포르노", "자위", "딸딸이", "딸치", "오르가즘", "오르가슴", "강간", "성폭행", "성폭력", "윤간", "몰카", "야설", "성관계", "성행위", "애무", "유두", "젖꼭지", "음경", "고환", "질내", "자지", "보지", "페니스", "빨통", "꼬추", "사정해", "원나잇", "스와핑", "노출녀", "벗방", "조건만남", "야한", "응응", "69자세", "돌려먹", "따먹",
];
const BAD_EN = [
  "fuck", "fucking", "fucker", "motherfucker", "shit", "shitty", "bitch", "bastard", "asshole", "dick", "dickhead", "cock", "pussy", "slut", "whore", "cunt", "twat", "wanker", "bullshit", "nigger", "nigga", "faggot", "fag", "retard", "chink", "spic", "kike", "tranny", "porn", "porno", "sex", "sexy", "nude", "nudes", "rape", "rapist", "cum", "cumshot", "blowjob", "handjob", "anal", "dildo", "boobs", "tits", "penis", "vagina", "nazi", "hitler", "kkk", "jihad",
];
const IMPERSONATE_KO = ["운영자", "관리자", "운영진", "운영팀", "운영자", "개발자", "개발팀", "개발진", "공식", "원소공방", "총관리자", "어드민", "시스템", "고객센터", "고객지원", "관리팀", "테스터", "검수팀", "바제", "baze"];
const IMPERSONATE_EN = ["admin", "administrator", "admins", "moderator", "mod", "gm", "staff", "official", "support", "system", "operator", "owner", "dev", "developer", "devteam", "baze", "root", "wonso", "wonsogongbang"];
// 낱말 안에 든 짧은 영어 금지어 가운데 걸러 내지 않을 화학 낱말(예외). 낱말 단위로 비교하므로 보통은 필요 없지만 합성어를 위해 둔다.
const SAFE_EN = new Set(["cumene", "cumulene", "cumyl", "cocaine", "analyte", "analysis", "analog", "analogue", "sexithiophene", "dickite", "nitrate"]);

const CONTACT_KO = ["카톡", "카카오톡", "카카오아이디", "텔레그램", "텔레", "오픈채팅", "오픈카톡", "디스코드", "인스타", "페이스북", "트위터", "라인아이디", "위챗", "연락주세요", "연락처", "문자주세요", "전화주세요", "전화번호", "주민번호", "주민등록", "계좌번호", "입금"];

const HANGUL_JAMO = /[\u3131-\u318e\u1100-\u11ff\ua960-\ua97f\ud7b0-\ud7ff]/;
const ZERO_WIDTH = /[\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff\u00ad]/g;

const hasAny = (hay: string, list: string[]) => list.find((w) => hay.includes(w));

/** 비교용 글: 호환 문자 정리, 소문자, 눈에 안 보이는 글자 제거. */
function fold(text: string) {
  return text.normalize("NFKC").replace(ZERO_WIDTH, "").toLowerCase();
}
/** 글자와 숫자만 남긴 글(띄어쓰기·점·기호로 끊어 쓴 금지어를 잡는다). */
const compact = (s: string) => s.replace(/[^\p{L}\p{N}]+/gu, "");
/** 숫자를 모두 뺀 글('시1발' 처럼 숫자를 끼운 것을 잡는다). */
const noDigits = (s: string) => s.replace(/\p{N}+/gu, "");
const words = (s: string) => s.split(/[^a-z]+/).filter(Boolean);

/** 모양이 같은 글자로 바꿔 쓴 영어 금지어('sh1t', 'f u c k')를 잡으려고 숫자·기호를 글자로 되돌린다. */
const leet = (s: string) => s.replace(/[0@]/g, "o").replace(/[1!|]/g, "i").replace(/\$/g, "s").replace(/3/g, "e").replace(/4/g, "a").replace(/5/g, "s").replace(/7/g, "t");

function personal(raw: string, c: string): string | null {
  const digits = raw.normalize("NFKC").replace(/[^\d]/g, "");
  if (/[\w.+-]+\s*@\s*[\w-]+(\s*\.\s*[a-z]{2,})/i.test(raw.normalize("NFKC")) || /골뱅이|\bat\b\s*(gmail|naver|daum|kakao|hanmail)/i.test(raw)) return "이메일 주소처럼 보여요";
  if (/@[a-z0-9_.]{3,}/i.test(raw.normalize("NFKC"))) return "SNS 아이디처럼 보여요";
  if (/(https?:\/\/|www\.)/i.test(raw) || /\b[a-z0-9-]{2,}\.(com|net|kr|co\.kr|io|me|org|xyz|app|dev|link|gg|tv)\b/i.test(raw.normalize("NFKC"))) return "인터넷 주소처럼 보여요";
  if (/(?:\+?82[-\s.]?)?0?1[016789][-\s.]?\d{3,4}[-\s.]?\d{4}/.test(raw.normalize("NFKC")) || /\b0\d{1,2}[-\s.]\d{3,4}[-\s.]\d{4}\b/.test(raw.normalize("NFKC"))) return "전화번호처럼 보여요";
  if (/\d{6}[-\s]?[1-4]\d{6}/.test(raw.normalize("NFKC"))) return "주민등록번호처럼 보여요";
  if (digits.length >= 10 && /^\d[\d\s\-.]{8,}\d$/.test(raw.normalize("NFKC").trim())) return "긴 숫자는 개인정보일 수 있어요";
  if (/\d{4}[-\s]\d{4}[-\s]\d{4}[-\s]\d{4}/.test(raw.normalize("NFKC"))) return "카드 번호처럼 보여요";
  const hit = hasAny(c, CONTACT_KO);
  if (hit) return "연락처나 SNS 아이디를 알려 주는 글은 쓸 수 없어요";
  return null;
}

const MSG = {
  profanity: "욕설이나 비속어로 읽힐 수 있는 표현이 있어요. 다른 표현으로 바꿔 주세요.",
  hate: "특정 사람이나 집단을 깎아내리는 표현이 있어요. 다른 표현으로 바꿔 주세요.",
  sexual: "노골적인 성적 표현이 있어요. 다른 표현으로 바꿔 주세요.",
  impersonation: "운영팀이나 공식 계정으로 오해할 수 있는 표현이에요. 다른 이름을 써 주세요.",
} as const;

/**
 * 글을 검사한다. 통과하면 정리한 글(앞뒤·겹친 공백 정리, 유니코드 정규화)을, 아니면 이유와 화면에 보일 문장을 돌려준다.
 * kind 마다 길이·글자 규칙이 다르다(닉네임 1~20, 물질 이름 2~20, 설명 0~120). 화학 이름은 모양만 보고 거르지 않는다.
 */
export function checkText(kind: TextKind, input: unknown): TextVerdict {
  if (typeof input !== "string") return { ok: false, code: "format", message: "글을 적어 주세요." };
  const text = input.normalize("NFC").replace(ZERO_WIDTH, "").replace(/\s+/g, " ").trim();
  const [min, max] = kind === "nickname" || kind === "creator" ? [1, 20] : kind === "staff" ? [1, 24] : kind === "substance" ? [2, 20] : kind === "catalog" ? [2, 60] : [0, 120];
  if (text.length < min || text.length > max) return { ok: false, code: "format", message: `${min === max ? max : `${min}~${max}`}자로 적어 주세요.` };
  if (text && !/\p{L}/u.test(text) && kind !== "description") return { ok: false, code: "format", message: "글자를 하나 이상 넣어 주세요." };
  if (HANGUL_JAMO.test(text)) return { ok: false, code: "format", message: "자음이나 모음만 따로 쓸 수 없어요. 완성된 글자로 적어 주세요." };
  if (kind === "description" ? !/^[\p{L}\p{N} ·\-_'’.,()+/%:;!?~\n]*$/u.test(text) : !/^[\p{L}\p{N} ·\-_'’.,()+]+$/u.test(text)) return { ok: false, code: "format", message: "이모티콘과 특수문자는 쓸 수 없어요." };
  if (!text) return { ok: true, text };

  const f = fold(text);
  const c = compact(f);
  const c2 = noDigits(c);
  const bad = (code: "profanity" | "hate" | "sexual" | "impersonation", hit?: string): TextVerdict => ({ ok: false, code, message: hit ? MSG[code] : MSG[code] });

  const pi = personal(text, c);
  if (pi) return { ok: false, code: "personal", message: `${pi}. 개인정보나 연락처는 쓰지 않아요.` };

  for (const hay of [c, c2]) {
    if (hasAny(hay, PROFANITY_KO)) return bad("profanity");
    if (hasAny(hay, HATE_KO)) return bad("hate");
    if (hasAny(hay, SEXUAL_KO)) return bad("sexual");
  }
  const lat = words(f);
  const latLeet = words(leet(f));
  const latJoined = leet(f).replace(/[^a-z]/g, "");
  for (const set of [lat, latLeet]) {
    for (const w of set) {
      if (SAFE_EN.has(w)) continue;
      if (BAD_EN.includes(w)) return bad(["porn", "porno", "sex", "sexy", "nude", "nudes", "rape", "rapist", "cum", "cumshot", "blowjob", "handjob", "anal", "dildo", "boobs", "tits", "penis", "vagina"].includes(w) ? "sexual" : ["nigger", "nigga", "faggot", "fag", "retard", "chink", "spic", "kike", "tranny", "nazi", "hitler", "kkk", "jihad"].includes(w) ? "hate" : "profanity");
    }
  }
  // 띄어 쓴 긴 영어 금지어('f u c k', 'f.u.c.k')
  for (const w of ["fuck", "shit", "bitch", "bastard", "asshole", "pussy", "whore", "nigger", "faggot", "porn"]) if (latJoined.includes(w) && !SAFE_EN.has(latJoined)) return bad(w === "nigger" || w === "faggot" ? "hate" : w === "porn" ? "sexual" : "profanity");

  if (kind !== "description") {
    const cImp = c.replace(/비공식/g, "");
    if (hasAny(cImp, IMPERSONATE_KO) || [...lat, ...latLeet].some((w) => IMPERSONATE_EN.includes(w))) return bad("impersonation");
    if (/^[\[(【〔]?(개발팀|운영팀|관리자|공식|staff|admin|official)[\])】〕]?/i.test(text)) return bad("impersonation");
  }
  return { ok: true, text };
}

/** 서버가 보관한 기존 글을 다시 훑을 때 쓴다: 통과하지 못하면 이유 코드, 통과하면 null. 길이·글자 규칙은 보지 않는다. */
export function suspectCode(kind: TextKind, text: string): string | null {
  const v = checkText(kind, text);
  if (v.ok) return null;
  return v.code === "format" ? null : v.code;
}
