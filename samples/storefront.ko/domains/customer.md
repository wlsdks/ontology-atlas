---
uid: cf8e7593-9185-4932-a0b9-bfbec7b3e5b7
slug: domains/customer
kind: domain
title: Customers
display_ko: 회원
display_en: Customers
description: "이 영역은 두 질문을 맡습니다. 화면 앞의 사람이 정말 그 회원인가, 그리고 다음 방문까지 쇼핑몰이 그 사람에 대해 무엇을 기억해도 되는가? 이름, 저장한 주소, 찜 목록처럼 다음 방문을 편하게 하는 기억과 쇼핑몰이 갖고 있으면 안 되는 기억을 여기서 가릅니다."
capabilities: [capabilities/account-closure, capabilities/address-book, capabilities/login, capabilities/membership-tier, capabilities/signup, capabilities/wishlist]
elements: [elements/address-record, elements/customer-account, elements/login-session, elements/tier-rule, elements/wishlist-entry]
relates: [domains/marketing, domains/order]
relation_notes: { domains/marketing: "누구에게 메시지를 보낼지는 마케팅이 고르지만, 회원 영역이 지키는 동의 범위 안에서만 고릅니다.", domains/order: "회원 영역은 사람에 관한 사실을, 주문 영역은 산 것을 가집니다. 회원 탈퇴는 둘을 떼어 내고 주문만 남깁니다." }
---

# 회원

이 영역은 두 질문을 맡습니다. 화면 앞의 사람이 정말 그 회원인가, 그리고 다음 방문까지 쇼핑몰이 그 사람에 대해 무엇을 기억해도 되는가? 이름, 저장한 주소, 찜 목록처럼 다음 방문을 편하게 하는 기억과 쇼핑몰이 갖고 있으면 안 되는 기억을 여기서 가릅니다.

흐름은 회원이 쇼핑몰과 지내는 시간을 따라갑니다. 먼저 가입하고, 로그인으로 본인임을 밝히고, 자주 쓰는 배송지는 주소록에, 갖고 싶은 것은 찜 목록에 둡니다. 구매가 쌓이면 회원 등급이 오르고, 마지막에는 탈퇴가 있습니다.

여기 규칙은 대부분 "이걸 기억해도 되나?"로 모입니다. 기술이 아니라 약속이라서, 무엇을 얼마 동안 갖고 있을지를 다른 무엇보다 먼저 정해야 합니다. 경계도 여기서 나옵니다. 주문 내역은 주문 영역에, 적립금은 적립 영역에 있고, 이 영역은 사람에 대한 사실만 갖습니다.

그 경계가 시험받는 곳이 회원 탈퇴입니다. 손님은 다 지워 주기를 바라고, 법은 주문 기록을 남기라고 합니다. 그래서 사람과 주문을 떼어 내고 주문만 남깁니다. "지웠다"고 말하려면 정말 지워야 하고, 남겨야 하는 것은 사람에게 붙어 있으면 안 됩니다.

## Includes

- 회원 계정을 만들고, 본인임을 확인하고, 닫는 일.
- 다음 방문을 위해 남겨 두는 주소, 찜한 상품, 동의 내용.
- 회원에게 보이는 등급과 그 등급에 붙은 혜택.

## Excludes

- 무엇을 샀는지. 회원이 떠난 뒤에도 주문 영역에 남습니다.
- 누구에게 메시지를 보낼지 고르는 일. 마케팅이 여기 남은 동의 안에서 정합니다.

## Uncertainty

다시 오지 않는 회원을 언제까지 기억해도 되는지는 정하지 않았습니다.
