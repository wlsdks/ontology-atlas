---
uid: de7878a3-f8af-4919-9711-244dc2ff68a7
slug: elements/stock-count-sheet
kind: element
title: Stock Count Sheet
display_ko: 실사 대장
display_en: Stock Count Sheet
description: "사람이 선반에서 실제로 센 수량입니다. 시스템이 알고 있던 수량과 따로 보관합니다."
domain: domains/inventory
---

# 실사 대장

사람이 선반에서 실제로 센 수량입니다. 시스템이 알고 있던 수량과 따로 보관합니다.

세는 동안에는 장부의 숫자를 보여 주지 않습니다. 답을 알고 세면 그 답에 맞추기 쉽기 때문입니다.

## Includes

- 선반, SKU, 센 수량, 센 사람, 센 시각.

## Excludes

- 숫자가 다를 때 바로잡는 일. 재고 조정으로 남깁니다.

## Uncertainty

세는 순간 누군가 꺼내고 있던 물건은 들어갔을 수도, 빠졌을 수도 있습니다. 이 대장만 보고는 알 수 없습니다.
