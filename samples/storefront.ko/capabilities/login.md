---
uid: a00abb55-c7f6-4101-a88f-6b1ccd77f307
slug: capabilities/login
kind: capability
title: Login
display_ko: 로그인
display_en: Login
description: "화면 앞의 사람이 회원 가입 때 만든 계정의 주인이라는 것을 이번 방문 동안만 증명합니다. 로그인은 이 사람이 누구인지에 답합니다. 무엇을 보여 줄지는 기능마다 스스로 정합니다."
domain: domains/customer
dependencies: [capabilities/signup]
elements: [elements/login-session]
relation_notes: { capabilities/signup: "로그인은 지금 화면 앞의 사람이 회원 가입에서 만든 신원의 주인임을 증명합니다. 그 계정이 없으면 증명할 대상이 없습니다." }
---

# 로그인

화면 앞의 사람이 회원 가입 때 만든 계정의 주인이라는 것을 이번 방문 동안만 증명합니다. 로그인은 이 사람이 누구인지에 답합니다. 무엇을 보여 줄지는 기능마다 스스로 정합니다.

## Includes

- 본인이 맞는지 확인하고 로그인 세션을 여는 일.
- 요청을 받거나 시간이 다 되면 그 세션을 끝내는 일.

## Excludes

- 계정을 만드는 일. 회원 가입에서 한 번만 합니다.
- 비회원이 주문번호와 연락처로 주문을 확인하는 일. 주문 조회가 계정 없이 열어 줍니다.

## Uncertainty

몇 번 틀리면 계정을 잠글지, 얼마 동안 잠글지 아직 저울질하고 있습니다.
