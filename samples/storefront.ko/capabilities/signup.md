---
uid: c43a5015-ac5c-46e5-8c8d-9a9c11c5385d
slug: capabilities/signup
kind: capability
title: Sign-up
display_ko: 회원 가입
display_en: Sign-up
description: "주문, 주소, 적립금, 쿠폰처럼 쇼핑몰의 다른 모든 것이 연결되는 계정을 만듭니다. 비회원으로도 주문할 수 있으니 가입은 꼭 지나야 하는 문이 아니라 선택입니다. 그래서 가입 화면은 지금 필요한 것만 묻고 나머지는 나중으로 미룹니다."
domain: domains/customer
relates: [capabilities/coupon-issue]
elements: [elements/customer-account]
relation_notes: { capabilities/coupon-issue: "새 계정에는 흔히 가입 환영 쿠폰이 따라옵니다. 그 쿠폰은 회원 가입이 아니라 쿠폰 발급이 만듭니다." }
---

# 회원 가입

주문, 주소, 적립금, 쿠폰처럼 쇼핑몰의 다른 모든 것이 연결되는 계정을 만듭니다. 비회원으로도 주문할 수 있으니 가입은 꼭 지나야 하는 문이 아니라 선택입니다. 그래서 가입 화면은 지금 필요한 것만 묻고 나머지는 나중으로 미룹니다.

## Includes

- 계정에 꼭 필요한 것 몇 가지만 묻고, 동의를 항목마다 따로 남기는 일.
- 이미 쓰고 있는 연락처로 계정을 또 만들지 못하게 하는 일.

## Excludes

- 다음에 왔을 때 본인임을 확인하는 일. 로그인이 맡습니다.
- 가입 축하 쿠폰. 쿠폰 발급이 만듭니다.

## Uncertainty

사람들이 가입 화면 어디에서 그만두는지 재 보지 않았습니다. 무엇이 "지금 필요한 것"인지는 아직 우리의 판단일 뿐입니다.
