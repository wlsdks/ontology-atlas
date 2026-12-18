---
uid: 638b1263-0ce9-4d54-8508-4378d84b5001
slug: elements/stock-ledger
kind: element
title: Stock Ledger
display_ko: 재고 원장
display_en: Stock Ledger
description: "늘고 줄어든 것을 하나도 빠짐없이 이어 적은 기록입니다. 현재 수량은 따로 저장하지 않고 이 기록에서 계산합니다. 수량이 이상해 보이면 여기서 어긋난 순간까지 거슬러 올라갑니다."
domain: domains/inventory
---

# 재고 원장

늘고 줄어든 것을 하나도 빠짐없이 이어 적은 기록입니다. 현재 수량은 따로 저장하지 않고 이 기록에서 계산합니다. 수량이 이상해 보이면 여기서 어긋난 순간까지 거슬러 올라갑니다.

## Includes

- 바뀔 때마다 한 줄씩. 입고, 판매, 되돌림, 정정.

## Excludes

- 지난 어느 날의 수량. 재고 스냅숏에서 더 빨리 볼 수 있습니다.

## Uncertainty

맨 앞의 기록은 처음 센 수량에서 출발합니다. 그 수량이 맞았는지는 이제 확인할 방법이 없습니다.
