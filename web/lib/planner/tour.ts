import type { TourStep } from "@/components/GuideTour";

/** 사용법 투어 문구 (2단계 · 3단계). 화면이 바뀌면 같이 고칠 것 */
export const TOUR_2: TourStep[] = [
  { selector: '[data-tour="search"]', title: "과목 찾기", body: "과목명, 코드, 교수, 학과 검색" },
  { selector: '[data-tour="cats"]', title: "구분", body: "전공, 교양, 교직 구분" },
  { selector: ".pl-course", title: "담기", body: "담기. 누르면 분반 고정·제외" },
  { selector: '[data-tour="next"]', title: "시간표 보기", body: "담은 과목으로 시간표 생성" },
];
export const TOUR_3: TourStep[] = [
  { selector: '[data-tour="must"]', title: "항상 넣을 과목", body: "선택한 과목은 모든 시간표에 포함. 서로 겹치면 하나씩 넣은 시간표로 표시" },
  { selector: '[data-tour="sort"]', title: "정렬과 조건", body: "정렬, 시간대·학점·교수님 조건" },
  { selector: '[data-tour="actions"]', title: "저장과 공유", body: "이미지 저장, 카톡 공유, 수강신청 코드" },
  { selector: '[data-tour="recs"]', title: "빈 시간 채우기", body: "빈 시간에 들어가는 과목" },
];
