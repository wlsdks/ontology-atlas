---
uid: f2630d86-4986-4320-b072-22a538c035cd
slug: capabilities/campaign-planning
kind: capability
title: Campaign Planning
display_ko: 기획전
display_en: Campaign Planning
description: "상품을 하나씩 할인하는 대신, 주제에 맞춰 고른 상품을 전용 페이지와 이야기로 묶습니다. 상품은 카테고리 트리에서 가져오고, 시작은 고객 메시지 발송으로 알립니다. 그래서 기획전이 실패할 때는 대개 상품을 잘못 골라서가 아니라 때를 놓쳐서입니다."
domain: domains/marketing
dependencies: [capabilities/customer-messaging, capabilities/product-category]
elements: [elements/campaign-page]
relation_notes: { capabilities/customer-messaging: "기획전은 고객 메시지 발송으로 오픈을 알립니다. 흔한 실패는 시점이어서, 페이지가 준비될 때까지 알림을 붙잡아 두어야 합니다.", capabilities/product-category: "기획전은 카테고리 관리가 지키는 카테고리 트리에서 상품을 고릅니다. 트리 자체는 건드리지 않습니다." }
---

# 기획전

상품을 하나씩 할인하는 대신, 주제에 맞춰 고른 상품을 전용 페이지와 이야기로 묶습니다. 상품은 카테고리 트리에서 가져오고, 시작은 고객 메시지 발송으로 알립니다. 그래서 기획전이 실패할 때는 대개 상품을 잘못 골라서가 아니라 때를 놓쳐서입니다.

## Includes

- 주제, 상품, 페이지, 여는 날과 닫는 날을 정하는 일.
- 페이지가 준비될 때까지 알림을 미뤄 두는 일.

## Excludes

- 몇 시간 동안만 값을 내리는 일. 타임세일입니다.
- 카테고리 트리에서 상품을 옮기는 일. 카테고리 관리의 몫이고 기획전 때문에 바꾸지 않습니다.

## Uncertainty

계절 기획전을 얼마나 일찍 시작해야 하는지 철마다 새로 배우고 있습니다.
