import React from 'react';
import { X, BookOpen } from 'lucide-react';

interface ManualModalProps {
  onClose: () => void;
}

const SECTIONS: Array<{ title: string; items: string[] }> = [
  {
    title: '1. ☀️ 출근 시 필수 체크 (유인 전환)',
    items: [
      '출근 카톡 인사 + 매장 특이사항 확인·공유',
      '매장 청소 & 야외테이블 설치',
      '(월) 포스기 재부팅 → 포스기 유인 전환 & 잠금장치 해제 (카운터·하부장 2개·창고·후문·외부/카운터 뒤 와인장)',
      '현금 시재 확인 후 "종료" & 이상 여부 카톡 공유 (※ 시재 확인 중 손님 계산 요청 시: 입력 화면 사진 촬영 후 창 닫고 계산 먼저 진행 — 창 닫으면 기록 소멸)',
      '설비 온도 체크 (온도 체크 일지 기록)',
    ],
  },
  {
    title: '2. 🌙 퇴근 시 필수 체크 (무인 전환)',
    items: [
      '당일 설비 온도 체크 · 폐기 처리 · 매대 정리 완료 확인',
      '야외테이블 정리 & 근무 시간 기록 (카운터 아래 달력)',
      '자물쇠 · 문 · 주류(와인장 등) 전부 잠그기 (※ 옆 상가 문: 화요일 열어두기 / 수요일 잠그기)',
      '현금 시재 확인·공유 → 25만 원 초과분 마감 출금 기입 & 실제 현금 왼쪽 맨 윗칸 분리 (근무 중 현금 이체 건 포함 계산)',
      '본인으로 "근무자 교대" + 정산지 카톡 공유',
      '포스 종료 후 무인(키오스크) 전환 확인 & 바코드 리더기 손님 사용 가능 위치 배치 후 퇴근',
    ],
  },
  {
    title: '3. 상품 입고 · 검품 · 진열',
    items: [
      '입고 즉시 건드리지 않은 전체 상태 사진 촬영',
      '우선순위: ① 저온(냉장/냉동/일반) → ② 상온 → ③ 주류 → ④ 와인 → ⑤ 택배 (상온·택배 혼재 주의)',
      '수량·창고 보관: 발주 수량 일치 시 체크(미입고/과다입고 보고), 창고에 넣는 상품은 사진 & 개수 체크 후 공유',
      '상태·기한·바코드: 포장/내용물 결함, 짧은 유통기한(10개 이상 대량 입고 별도 보고), 신규·택배·주류·와인 바코드 인식 여부 보고',
      '택배 물류: 외부 라벨 확인 → 매장 상품이면 개봉 후 내용물 공유 → 바코드 확인 후 진열',
    ],
  },
  {
    title: '4. 결제 · 바코드 · 영수증 · 반품',
    items: [
      '바코드: 디자인이 달라도 번호가 같으면 동일 상품. 와인은 한국 바코드 기준 스캔',
      '분할결제: 현금+카드 가능(상품 스캔 → 현금 입력 → 카드) / 카드+카드 불가(상품 나눠 별도 결제)',
      '영수증: "봉투 필요하세요? / 영수증 드릴까요?" → 요청 시 기본 간이영수증 (상세 미표기는 결제 직후에만 가능)',
      '반품·교환: 영수증·구매 카드·상품 상태 필수 확인 (타 매장 구매 주의). 저온·생탁·개봉·의류 등은 불가 안내',
      '일부 반품: 판매내역 선택 → 반품 → 재계산 → 반품 상품만 삭제 → 재결제 확인',
    ],
  },
  {
    title: '5. 매대 관리 · 페이스업 · 재고 · 와인',
    items: [
      '손님 결제 후 틈틈이 페이스업·보충 (전진 진열 + 상품명 정면 정렬 + 가격표 위치 일치)',
      '선입선출(FIFO): 매대·워크인·창고 모두 유통기한 빠른 상품이 무조건 앞으로',
      '창고 재고 원칙: 창고에 노는 상품 금지(매대 최대 진열 우선). 미진열·과다재고 즉시 공유',
      '와인/위스키: 복도 유리벽이 메인 진열장(없는 품목은 카운터 장에서 이동). 찾는 상품 없을 시 입고 가능 시 구비 안내 후 카톡 메모',
    ],
  },
  {
    title: '6. 유통기한 · 폐기 관리',
    items: [
      '유통기한 리스트 참고하되 누락 상품·과일 무름/변질 수시 확인',
      '보고: 유통기한·바코드·수량이 보이게 촬영해 카톡 공유 (안 보이면 상품명 사진 1장 추가)',
      '보관 기준 (당일 폐기 vs 내일 예정): 저온(워크인 폐기바구니) / 냉동(검은 비닐 후 수직냉동고 맨 아래) / 상온(상온반품박스)',
    ],
  },
  {
    title: '7. 📱 발주 사이트 재고 체크',
    items: [
      '공통: 창고 재고를 매대·냉장고에 먼저 Full 보충 후 체크 시작 (중복 발주 방지)',
      '상온: 바코드 스캔 / 사진검색 / 월·목 정기체크(생수·팬티·슬리퍼) → 실사 완료 및 전송 + 상온 피킹박스 수량 공유',
      '저온: 오후 10시 실시 (체크 가능 22:00~01:00) · 원터치 체크리스트 전송 (리스트 외 상품은 보조 스캐너)',
      '주류: 창고→냉장고 보충 & 앞면 라벨 정면 정렬 확인 후 체크리스트 전송',
    ],
  },
  {
    title: '8. 🌡️ 설비 온도 체크 (냉장 0~10℃ / 냉동 -30~-20℃)',
    items: [
      '오픈 쇼케이스(좌측 상단) / 수직냉동고 A·B(하단 중앙) / 아이스크림(맞은편) / 워크인(창고 출입문 위)',
      '온도계 숫자가 잘 안 뜰 때는 30분 뒤에 다시 체크해서 기록 (이상 온도 시 즉시 공유)',
    ],
  },
  {
    title: '9. 기본 근무 수칙 & 소통',
    items: [
      '출근 인사·업무 결과·매장 특이사항은 카톡으로 반드시 공유 (전화 미연결 시 사진·내용 남기기)',
      '블라인드·잠금장치 등 매장 시설물은 파손 주의하여 부드럽게 취급, 이상 발견 시 즉시 공유',
      '휴식·휴대폰 사용은 손님 응대 및 판매 후 정리(페이스업·보충·폐기)를 먼저 마친 뒤 틈틈이 진행',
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
