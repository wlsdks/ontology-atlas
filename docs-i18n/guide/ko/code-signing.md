# 코드 서명 정책

코드 서명은 파일을 누가 배포했는지, 그 뒤로 바뀌지 않았는지 보여 줘요. 이
페이지에서는 Ontology Atlas의 내려받기 파일에 어떻게 서명하는지, 무엇에
서명하는지, 누가 승인하는지 설명해요.

## 시스템별 서명 방식

- **Windows x64**: 아직 서명되지 않았어요. 오픈소스 소프트웨어에 무료로 서명해 주는
  [SignPath Foundation](https://signpath.org)이 이 프로젝트의 서명을 마련해 줬고,
  2026-12-14에 시험용 인증서로 서명하는 데 성공했어요. 정식 인증서는 아직 발급되지
  않았어요. 발급될 때까지는 서명 없이 배포하고, 실행하기 전에 SmartScreen이 경고할 수
  있어요.
- **macOS**: 이 프로젝트의 Apple Developer ID로 서명하고 Apple의 공증을 받아요.
- **Linux x64**: `.deb`, `.rpm`, AppImage는 Atlas의 업데이트 키로 서명하고, 앱은
  업데이트를 설치하기 전에 이 서명을 확인해요.

정식 인증서가 발급되고 그 인증서로 서명한 릴리스가 나오면, Windows 파일에는 다음
내용이 적용돼요.

> Free code signing provided by [SignPath.io](https://about.signpath.io),
> certificate by [SignPath Foundation](https://signpath.org)

그때부터 Windows에는 게시자가 SignPath Foundation으로 표시돼요.

## 서명 대상

[공개 저장소](https://github.com/wlsdks/ontology-atlas)에서 GitHub Actions가 빌드한
파일에만 서명해요. 다른 곳에서 만든 프로그램에는 이 프로젝트의 이름으로 서명하지
않아요. Windows 서명이 시작되면 릴리스 서명 요청마다 사람이 직접 승인해요.

## 담당자

- **커미터, 리뷰어**: [wlsdks](https://github.com/wlsdks). 다른 사람이 보낸 변경은
  검토한 뒤에 병합해요.
- **서명 요청 승인자**: [wlsdks](https://github.com/wlsdks)

## 개인정보

Atlas에는 계정도, 텔레메트리도, 백엔드 서버도 없고, 폴더를 업로드하지 않아요.
[데이터·개인정보·안전](/guide/trust)에 끌 수 있는 업데이트 확인까지 앱의 모든
외부 연결과, 받은 파일을 확인하고 앱을 제거하는 방법이 있어요.

## 문제 알리기

서명된 파일이 이상하거나 악성코드처럼 동작하면
[SECURITY.md](https://github.com/wlsdks/ontology-atlas/blob/main/SECURITY.md)를 따라
알려 주세요.
