/* ① Firebase 콘솔 → 프로젝트 설정 → 내 앱 → "SDK 설정 및 구성"에서 복사한 값을 아래에 붙여넣으세요.
 *    (이 값들은 공개돼도 괜찮은 '주소' 같은 정보예요. 실제 보안은 firestore.rules가 지켜요.) */
window.FIREBASE_CONFIG = {
  apiKey: "AIzaSyA-7t2TJBb9N2FgXPtLDzEFG4nOTzMvZZE",
  authDomain: "ktm-portal-1a7e3.firebaseapp.com",
  projectId: "ktm-portal-1a7e3",
  storageBucket: "ktm-portal-1a7e3.firebasestorage.app",
  messagingSenderId: "612082734205",
  appId: "1:612082734205:web:e16196b3a11802da78cd14"
};

/* ② 관리자(실장) 이메일 — firestore.rules 맨 위의 ownerEmail()과 똑같이 적으세요. */
window.OWNER_EMAIL = "ktmgroupnyc@gmail.com";

/* ②-1 포털 관리 담당(문제 해결 담당) 직원 이메일 — 직원 정보 수정·이메일 추가·로그인 목록 갱신 가능.
 *      결재 권한은 바뀌지 않아요. firestore.rules의 portalAdmins()와 똑같이 적으세요. */
window.PORTAL_ADMINS = ["jooeun@ktmgroupnyc.com", "youngji@ktmgroupnyc.com", "jk@ktmgroupnyc.com"];

/* ②-2 모든 직원 기록을 볼 수 있는 사람(보기만, 결재 권한은 그대로). firestore.rules의 fullViewers()와 똑같이 적으세요. */
window.FULL_VIEWERS = ["jk@ktmgroupnyc.com"];

/* ③ 결재 알림 자동 메일: Google Apps Script 배포 후 받은 "웹 앱 URL"을 따옴표 안에 붙여넣으세요.
 *    비워 두면 자동 발송 없이 "메일 초안 열기" 버튼만 나와요. */
window.MAIL_WEBAPP_URL = "https://script.google.com/macros/s/AKfycbzhUDfu28_d6HdY1H7Swf3XyFRuhVRPyvcbw2Igjp1re94rvxFxPPJnt3r5fivrHFcK/exec";

/* ④ 푸시 알림: Firebase 콘솔 → 프로젝트 설정 → 클라우드 메시징 → 웹 푸시 인증서의 "키 쌍"을 붙여넣으세요.
 *    비워 두면 푸시 알림 없이 앱 안 팝업만 동작해요. */
window.FCM_VAPID_KEY = "BCEKu4FOknHOiqshzE2LEAAAHqg8OssuqyNNYHrf1l6Uo5QVEdboKk-b7PjmZ7jALIJ4H_pOrn48nhCBxH6NgzA";

/* Google 계정 로그인 버튼을 숨기려면 false로 바꾸세요. */
window.ENABLE_GOOGLE_LOGIN = false;
