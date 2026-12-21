import React from 'react';
import { X, BookOpen } from 'lucide-react';

interface ManualModalProps {
  onClose: () => void;
}

const SECTIONS: Array<{ title: string; items: string[] }> = [
  {
    title: '1. 출근 · 영업 준비 · 마감(무인 전환)',
    items: [
      '출근 & 유인 전환: 앱에서 [출근·오픈 체크] 진행 → 포스 유인 전환 & 잠금장치 해제(카운터·하부장·창고·후문·와인장) → 현금 시재 확인 후 종료',
      '시재 확인 중 손님 응대: 계산 요청 시 입력 화면을 사진으로 남긴 뒤 창을 닫고 계산 먼저 진행 (창을 끄면 기록 소멸)',
      '무인 전환(마감): 앱에서 [퇴근·마감 체크] 진행 → 25만 원 초과분(현금 이체 포함) 마감 출금 & 왼쪽 맨 윗칸 분리 → 본인 근무자 교대 → 바코드 리더기 손님 사용 가능 위치 배치',
    ],
  },
  {
    title: '2. 상품 입고 · 검품 · 진열',
    items: [
      '입고 즉시 건드리지 않은 전체 상태 사진 촬영',
      '우선순위: ① 저온(냉장/냉동/일반) → ② 상온 → ③ 주류 → ④ 와인 → ⑤ 택배 (상온·택배 혼재 주의)',
      '필수 보고: 발주 수량 일치 여부(미입고/과다입고), 파손·결함, 짧은 유통기한(10개 이상 별도 보고), 신규·택배·주류·와인 바코드 인식 여부',
    ],
  },
  {
    title: '3. 결제 · 바코드 · 영수증 · 반품',
    items: [
      '바코드: 디자인이 달라도 번호가 같으면 동일 상품. 와인은 한국 바코드 기준 스캔',
      '분할결제: 현금+카드 가능(상품 스캔 → 현금 입력 → 카드) / 카드+카드 불가(상품 나눠 별도 결제)',
      '영수증: "봉투 필요하세요? / 영수증 드릴까요?" → 요청 시 기본 간이영수증 (상세 미표기는 결제 직후에만 가능)',
      '반품·교환: 영수증·구매 카드·상품 상태 필수 확인. 저온·생탁·개봉·의류 등은 불가 안내',
      '일부 반품: 판매내역 선택 → 반품 → 재계산 → 반품 상품 삭제 → 재결제 확인',
    ],
  },
  {
    title: '4. 매대 관리 · 페이스업 · 재고 · 와인',
    items: [
      '손님 결제 후 틈틈이 페이스업·보충 (전진 진열 + 상품명 정면 정렬 + 가격표 위치 일치)',
      '선입선출(FIFO): 매대·워크인·창고 모두 유통기한 빠른 상품이 무조건 앞으로',
      '창고 재고 원칙: 창고에 노는 상품 금지(매대 최대 진열). 미진열·과다재고는 앱 [창고 모니터링]에 등록',
      '와인/위스키: 복도 유리벽이 메인 진열장(없는 품목은 카운터 장에서 이동). 찾는 상품 없을 시 입고 가능 시 구비 안내 후 메모',
    ],
  },
  {
    title: '5. 유통기한 · 폐기 관리',
    items: [
      '유통기한 리스트 참고하되 누락 상품·과일 무름/변질 수시 확인',
      '보고: 유통기한·바코드·수량이 보이게 촬영 (안 보이면 상품명 사진 1장 추가)',
      '보관: 저온(워크인 폐기바구니) / 냉동(검은 비닐 후 수직냉동고 맨 아래) / 상온(상온반품박스)',
    ],
  },
  {
    title: '6. 📱 발주 사이트 재고 체크',
    items: [
      '공통: 창고 재고를 매대·냉장고에 먼저 Full 보충 후 체크 시작 (중복 발주 방지)',
      '상온: 바코드 스캔 / 사진검색 / 월·목 정기체크(생수·팬티·슬리퍼) → 실사 완료 및 전송 + 피킹박스 수량 공유',
      '저온: 오후 10시 실시 (체크 가능 22:00~01:00) · 원터치 체크리스트 전송',
      '주류: 창고 보충 & 라벨 정면 정렬 확인 후 체크리스트 전송',
    ],
  },
  {
    title: '7. 🌡️ 설비 온도 체크 (냉장 0~10℃ / 냉동 -30~-20℃)',
    items: [
      '체크 방법: 별도 종이·카톡 기록 없이 편의점 발주 사이트 메인 → [설비 온도 체크]에서 5개 설비 온도를 입력하고 저장',
      '온도계 위치: 오픈 쇼케이스(좌측 상단) / 수직냉동고 A·B(하단 중앙) / 아이스크림(맞은편) / 워크인(창고 출입문 위)',
      '이상·미표시 시: 온도계가 안 뜨면 [안 뜸] 체크 후 저장 · 기존과 차이가 크거나 범위 이탈 시 30분 뒤 한 번 더 재체크 (재체크 때도 계속 이상하면 점장님께 전화/카톡 연락)',
    ],
  },
  {
    title: '8. 기본 근무 수칙 & 소통',
    items: [
      '업무 결과·매장 특이사항은 반드시 공유 (통화 미연결 시 사진·내용 카톡 남기기)',
      '블라인드·잠금장치 등 매장 시설물은 파손 주의하여 부드럽게 취급',
      '휴식·휴대폰 사용은 손님 응대 및 판매 후 정리(페이스업·보충·폐기)를 먼저 마친 뒤 진행',
    ],
  },
];

export const ManualModal: React.FC<ManualModalProps> = ({ onClose }) => {
  return (
    <div className="fixed inset-0 z-[80] bg-ink/55 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-5">
      <div className="w-full max-w-lg max-h-[88vh] bg-white rounded-3xl shadow-2xl border border-line flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-line flex items-center justify-between bg-canvas">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-sage-50 border border-sage-200 text-sage-deep flex items-center justify-center">
              <BookOpen className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-ink">근무자 핵심 교육 매뉴얼</h2>
              <p className="text-[11px] text-ink-faint">블루25 시타딘호텔점 · 1페이지 요약</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full text-ink-faint hover:text-ink hover:bg-sunken flex items-center justify-center"
            aria-label="닫기"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {SECTIONS.map((sec) => (
            <section key={sec.title} className="bg-canvas/70 border border-line/80 rounded-2xl p-3.5 space-y-2">
              <h3 className="text-xs font-extrabold text-sage-deep">{sec.title}</h3>
              <ul className="space-y-1.5">
                {sec.items.map((item, idx) => (
                  <li key={idx} className="text-[12.5px] leading-relaxed text-ink-soft flex gap-2 break-keep">
                    <span className="text-sage font-bold shrink-0">•</span>
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>

        <div className="px-5 py-3 border-t border-line bg-white">
          <button
            type="button"
            onClick={onClose}
            className="w-full h-11 rounded-2xl bg-ink text-white text-sm font-bold hover:bg-ink-soft transition-colors"
          >
            확인했습니다
          </button>
        </div>
      </div>
    </div>
  );
};
