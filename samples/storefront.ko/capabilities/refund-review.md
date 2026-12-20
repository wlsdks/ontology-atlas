---
uid: e0a97ec7-f022-4bee-85bf-6b590a1601ee
slug: capabilities/refund-review
kind: capability
title: Refund Review
display_ko: 환불 심사
display_en: Refund Review
description: "돌아온 물건을 보고 돈을 돌려줄지, 얼마를 돌려줄지를 돈이 움직이기 전에 정합니다. 한번 나간 돈은 되찾기 어려우니 판단이 돈보다 먼저입니다. 작은 금액은 자동으로 흘려보내서 사람의 눈은 이상한 경우로 갑니다."
domain: domains/support
dependencies: [capabilities/refund]
elements: []
relation_notes: { capabilities/refund: "환불 심사는 돈을 돌려줄지와 얼마를 돌려줄지 정합니다. 그 돈을 실제로 보내는 일은 환불 처리에 맡깁니다." }
---

# 환불 심사

돌아온 물건을 보고 돈을 돌려줄지, 얼마를 돌려줄지를 돈이 움직이기 전에 정합니다. 한번 나간 돈은 되찾기 어려우니 판단이 돈보다 먼저입니다. 작은 금액은 자동으로 흘려보내서 사람의 눈은 이상한 경우로 갑니다.

## Includes

- 손님이 밝힌 이유와 돌아온 물건을 견주어 보는 일.
- 사용한 흔적이나 배송비만큼 뺄 것을 빼고 금액을 정하는 일.

## Excludes

- 돈을 보내는 일. 환불 처리에 맡깁니다.
- 물건을 가져오는 일. 반품 회수가 먼저 끝냅니다.

## Open questions

- 부분 환불하면 환불한 상품으로 받은 적립금도 돌려주나요?
