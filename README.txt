DASH MOBILE 온라인 (친구와 같이 하는 서버 버전)
=============================================

이 폴더에는 5개 파일이 들어 있습니다.
  index.html    게임 본체
  server.js     방 코드를 중계하는 서버 (외부 패키지 필요 없음)
  package.json  서버 실행 설정
  render.yaml   Render.com 자동 설정
  README.txt    이 설명서

[이 서버가 하는 일]
- "팀 만들기"와 "방 코드로 입장"이 서버를 통해 동작합니다.
- 최대 10명이 한 방에 들어갈 수 있고, 빈자리는 봇이 채웁니다.
- 게임 계산은 방장의 폰/PC에서 하고, 서버는 메시지만 전달합니다. 그래서 서버가 가벼워 무료 플랜으로 충분합니다.
- 방장이 나가면 그 판은 끝납니다.

[방법 1: GitHub + Render (추천, 폰으로 가능)]
1. GitHub에 새 저장소(Public)를 만들고 이 5개 파일을 모두 올립니다.
2. render.com에 GitHub 계정으로 가입합니다.
3. New + → Blueprint를 누르고 방금 만든 저장소를 고르면 render.yaml을 읽어 자동으로 설정됩니다.
   (Blueprint가 안 보이면 New + → Web Service → 저장소 선택 →
    Runtime: Node, Build Command: 비워 두기, Start Command: node server.js, Plan: Free)
4. 배포가 끝나면 https://이름.onrender.com 주소가 생깁니다. 이 주소를 친구에게 보내세요.
5. 접속해서 "팀 만들기"를 누르면 4자리 코드가 나옵니다. 친구는 같은 주소에서 코드를 넣고 "입장"을 누릅니다.

[무료 플랜 참고]
- 15분 동안 아무도 접속하지 않으면 서버가 잠듭니다. 다시 접속하면 1분쯤 뒤에 깨어납니다.
- 친구를 부르기 전에 먼저 주소를 한 번 열어 두면 편합니다.

[방법 2: 내 컴퓨터에서 실행]
- Node.js 18 이상이 설치된 컴퓨터에서 이 폴더를 열고
    node server.js
  를 실행한 뒤 http://컴퓨터IP:3000 으로 접속합니다. (같은 와이파이의 친구만 가능)

[방법 3: GitHub Pages 주소와 함께 쓰기]
- index.html만 GitHub Pages에 올렸다면, 접속 주소 뒤에 서버 주소를 붙여 쓰세요.
    https://내아이디.github.io/dash-mobile/?server=이름.onrender.com
- 매번 붙이기 싫다면 index.html 안의 const WS_DEFAULT=''; 를
    const WS_DEFAULT='wss://이름.onrender.com/ws';
  로 고쳐서 다시 올리면 됩니다.

[문제가 생기면]
- "온라인 서버에 연결하지 못했어요": 서버가 잠들어 있을 수 있습니다. 1분 뒤 다시 시도하세요.
- 코드를 넣어도 방장을 못 찾는 경우: 코드의 영문/숫자가 맞는지 확인하세요. 방장이 먼저 방을 만들어야 합니다.
- 서버 상태 확인: 주소 뒤에 /healthz 를 붙였을 때 ok 라고 나오면 정상입니다.
