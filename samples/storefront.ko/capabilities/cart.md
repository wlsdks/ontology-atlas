---
uid: b000aa3e-d9da-4e0d-bcc1-644934df42f1
slug: capabilities/cart
kind: capability
title: Shopping Cart
display_ko: 장바구니
display_en: Shopping Cart
description: "손님이 사려는 것을 담아 두지만, 손님도 쇼핑몰도 아직 아무것도 약속하지 않습니다. 탭을 닫아도 담은 것은 그대로 남습니다. 장바구니에 담는다고 재고를 잡아 두지는 않습니다. 재고는 결제를 시작할 때에야 잡으므로, 담아 둔 사이에 품절될 수 있습니다."
domain: domains/order
dependencies: [capabilities/product-detail]
elements: [elements/cart-session]
review_state: confirmed
reviewed_by: dana
reviewed_at: 2026-08-20
reviewed_digest: 6e78d4e9f4c4d88efe05343fbc543575
relation_notes: { capabilities/product-detail: "상품은 상품 상세에서 고른 옵션과 가격 그대로 장바구니에 담깁니다. 그 페이지가 보여 준 것과 나중에 결제할 금액은 절대 어긋나면 안 됩니다." }
---

# 장바구니

손님이 사려는 것을 담아 두지만, 손님도 쇼핑몰도 아직 아무것도 약속하지 않습니다. 탭을 닫아도 담은 것은 그대로 남습니다. 장바구니에 담는다고 재고를 잡아 두지는 않습니다. 재고는 결제를 시작할 때에야 잡으므로, 담아 둔 사이에 품절될 수 있습니다.

## Includes

- 상품을 담고, 수량과 옵션을 바꾸고, 빼는 일.
- 다음에 왔을 때 담아 둔 그대로 다시 보여 주는 일.

## Excludes

- 주소, 쿠폰, 결제 수단. 주문서 작성에서 정합니다.
- 마음에 들지만 이번에 살 것은 아닌 상품. 찜 목록에 둡니다.

## Uncertainty

비회원으로 담다가 로그인하면 예전에 담아 둔 것과 어떻게 합칠지 정한 규칙이 없습니다.
