---
uid: 3412a821-f1bc-45a4-b2ea-087f08714ada
slug: capabilities/referral
kind: capability
title: Referral Programme
display_ko: 친구 추천
display_en: Referral Programme
description: "새 손님을 데려온 기존 회원에게 보답합니다. 두 사람 모두에게 쿠폰을 발급하므로, 새 손님 한 명을 데려오는 데 얼마가 드는지 보입니다. 가장 흔한 실패는 자기가 자기를 추천하는 것입니다. 보상을 가입할 때 줄지 첫 구매 뒤에 줄지는 어느 쪽이든 잃는 것이 있는 선택입니다."
domain: domains/marketing
dependencies: [capabilities/coupon-issue]
elements: [elements/referral-code]
relation_notes: { capabilities/coupon-issue: "친구 추천은 양쪽에 쿠폰으로 보상합니다. 조건이 채워지면 그 쿠폰은 쿠폰 발급이 만들어 줍니다." }
---

# 친구 추천

새 손님을 데려온 기존 회원에게 보답합니다. 두 사람 모두에게 쿠폰을 발급하므로, 새 손님 한 명을 데려오는 데 얼마가 드는지 보입니다. 가장 흔한 실패는 자기가 자기를 추천하는 것입니다. 보상을 가입할 때 줄지 첫 구매 뒤에 줄지는 어느 쪽이든 잃는 것이 있는 선택입니다.

## Includes

- 회원마다 코드를 주고, 그 코드로 온 새 손님을 연결하는 일.
- 조건이 채워지면 두 사람 모두에게 쿠폰을 보내는 일.

## Excludes

- 스스로 찾아온 사람에게 주는 환영 혜택. 쿠폰 발급에 맡깁니다.
- 회원 자신이 또 샀을 때의 보상. 적립금으로 줍니다.

## Uncertainty

한 주소에 사는 두 사람은 자기 추천처럼 보입니다. 가족인지 속임수인지 가릴 방법이 분명하지 않습니다.
