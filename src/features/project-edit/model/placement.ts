import type { Category } from '@/entities/category';
import type { Project, ProjectPosition } from '@/entities/project';

export const PROJECT_CARD_WIDTH = 220;
export const PROJECT_CARD_HEIGHT = 140;

const CATEGORY_PADDING = 48;
const GRID_GAP_X = 28;
const GRID_GAP_Y = 24;
const OVERLAP_PADDING = 16;

type Rect = {
  left: number;
  top: number;
  right: number;
  bottom: number;
};

function toRect(position: ProjectPosition): Rect {
  return {
    left: position.x,
    top: position.y,
    right: position.x + PROJECT_CARD_WIDTH,
    bottom: position.y + PROJECT_CARD_HEIGHT,
  };
}

function expandRect(rect: Rect, padding: number): Rect {
  return {
    left: rect.left - padding,
    top: rect.top - padding,
    right: rect.right + padding,
    bottom: rect.bottom + padding,
  };
}

function overlaps(a: Rect, b: Rect) {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

function buildCandidatePositions(category: Category): ProjectPosition[] {
  const minX = Math.round(category.position.x - category.size.width / 2 + CATEGORY_PADDING);
  const maxX = Math.round(category.position.x + category.size.width / 2 - CATEGORY_PADDING - PROJECT_CARD_WIDTH);
  const minY = Math.round(category.position.y - category.size.height / 2 + CATEGORY_PADDING);
  const maxY = Math.round(category.position.y + category.size.height / 2 - CATEGORY_PADDING - PROJECT_CARD_HEIGHT);

  if (maxX < minX || maxY < minY) {
    return [
      {
        x: Math.round(category.position.x - PROJECT_CARD_WIDTH / 2),
        y: Math.round(category.position.y - PROJECT_CARD_HEIGHT / 2),
      },
    ];
  }

  const candidates: ProjectPosition[] = [];
  for (let y = minY; y <= maxY; y += PROJECT_CARD_HEIGHT + GRID_GAP_Y) {
    for (let x = minX; x <= maxX; x += PROJECT_CARD_WIDTH + GRID_GAP_X) {
      candidates.push({ x, y });
    }
  }

  return candidates.sort((a, b) => {
    const centerAX = a.x + PROJECT_CARD_WIDTH / 2;
    const centerAY = a.y + PROJECT_CARD_HEIGHT / 2;
    const centerBX = b.x + PROJECT_CARD_WIDTH / 2;
    const centerBY = b.y + PROJECT_CARD_HEIGHT / 2;
    const distanceA = Math.hypot(centerAX - category.position.x, centerAY - category.position.y);
    const distanceB = Math.hypot(centerBX - category.position.x, centerBY - category.position.y);
    return distanceA - distanceB;
  });
}

export function findProjectPlacement(category: Category | undefined, projects: Project[]): ProjectPosition {
  if (!category) {
    return { x: -110, y: -70 };
  }

  const occupied = projects
    .filter((project) => project.category === category.id)
    .filter((project) => project.position !== undefined)
    .map((project) => expandRect(toRect(project.position!), OVERLAP_PADDING));

  for (const candidate of buildCandidatePositions(category)) {
    const rect = toRect(candidate);
    if (occupied.every((existing) => !overlaps(rect, existing))) {
      return candidate;
    }
  }

  return {
    x: Math.round(category.position.x - PROJECT_CARD_WIDTH / 2),
    y: Math.round(category.position.y - PROJECT_CARD_HEIGHT / 2),
  };
}
