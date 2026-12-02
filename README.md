# KTM GROUP Employee Portal

근태·휴가 포털 웹사이트 파일이에요. 주소: https://ktmgroupnyc.github.io/ktm-portal/

| 파일 | 하는 일 |
|---|---|
| `index.html` | 포털 화면과 휴가·PTO·오버타임 계산 |
| `auth.js` | 로그인, Firebase 데이터 연결, 알림 팝업·푸시 |
| `firebase-config.js` | Firebase 연결 정보, 관리자 이메일, 메일·푸시 설정 |
| `sw.js` | 앱 설치(PWA)와 푸시 알림. 파일을 고칠 때마다 VERSION 숫자를 올려요 |
| `manifest.webmanifest`, `icons/` | 홈 화면 앱 이름과 아이콘 |
| `fonts/` | 글꼴 |
| `firestore.rules` | 보안 규칙 사본. 실제 적용은 Firebase 콘솔 → Firestore → Rules에 붙여넣어야 돼요 |

직원 데이터는 이 저장소가 아니라 Firebase에 있어요. 직원 개인정보가 담긴 파일은 이 저장소에 올리지 마세요.
