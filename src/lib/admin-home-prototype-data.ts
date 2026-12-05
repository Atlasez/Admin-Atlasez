export type HomePrototypeTask = {
  id: string;
  genre: string;
  title: string;
  status: string;
  assignee: string;
  due: string;
  overdue?: boolean;
  summary: string;
  updated: string;
  href: string;
};

export type HomePrototypeEvent = {
  id: string;
  genre: string;
  title: string;
  day: string;
  time: string;
  place: string;
  attendees: string;
  summary: string;
  href: string;
};

export type HomePrototypeMember = {
  genre: string;
  name: string;
  role: string;
  focus: string;
};

export type HomePrototypeProject = {
  id: string;
  areaId: string;
  name: string;
  description: string;
  lead: string;
  progress: number;
  projectHref: string;
  taskHref: string;
  calendarHref: string;
  managementHref: string;
  tasks: HomePrototypeTask[];
  events: HomePrototypeEvent[];
  members: HomePrototypeMember[];
};

export type HomePrototypeArea = {
  id: string;
  name: string;
  description: string;
  projectIds: string[];
};

export const HOME_PROTOTYPE_AREAS: HomePrototypeArea[] = [
  {
    id: "learning-content",
    name: "学び・コンテンツ",
    description: "記事制作と学びの場",
    projectIds: ["atlas", "seminar-platform"],
  },
  {
    id: "community-events",
    name: "交流・イベント",
    description: "交流事業とイベント",
    projectIds: ["student-council-exchange", "thinking-cafe"],
  },
  {
    id: "organization-operations",
    name: "組織運営",
    description: "日々の調整と運営基盤",
    projectIds: ["secretariat"],
  },
];

export const HOME_PROTOTYPE_PROJECTS: HomePrototypeProject[] = [
  {
    id: "atlas",
    areaId: "learning-content",
    name: "学習サイト「アトラス」",
    description: "記事制作、レビュー、学習コンテンツの運営",
    lead: "編集チーム",
    progress: 68,
    projectHref: "/admin/atlas/",
    taskHref: "/admin/operations/?project=atlas",
    calendarHref: "/admin/calendar/?project=atlas",
    managementHref: "/admin/manage/?project=atlas",
    tasks: [
      {
        id: "atlas-application-reply",
        genre: "メンバー対応",
        title: "運営参加応募への返信を確認",
        status: "未対応",
        assignee: "担当A",
        due: "期限超過",
        overdue: true,
        summary: "応募内容と担当状況を確認し、返信の準備を進める",
        updated: "昨日 16:20",
        href: "/admin/applications/?project=atlas",
      },
      {
        id: "atlas-linear-review",
        genre: "記事制作",
        title: "「線形代数の基礎」の最終レビュー",
        status: "レビュー待ち",
        assignee: "担当B",
        due: "今日 17:00",
        summary: "例題の解答と定義の表記を確認する",
        updated: "今日 10:12",
        href: "/admin/articles/",
      },
      {
        id: "atlas-illustration-update",
        genre: "記事制作",
        title: "入門記事の図版を差し替える",
        status: "進行中",
        assignee: "あなた",
        due: "明日",
        summary: "差し替え候補を確認し、記事に反映する",
        updated: "今日 09:40",
        href: "/admin/operations/?project=atlas",
      },
    ],
    events: [
      {
        id: "atlas-review-meeting",
        genre: "記事制作・公開",
        title: "記事レビュー会",
        day: "今日",
        time: "15:00",
        place: "オンライン",
        attendees: "編集チーム",
        summary: "レビュー中の記事と公開予定を確認する",
        href: "/admin/calendar/?project=atlas",
      },
      {
        id: "atlas-publish-window",
        genre: "記事制作・公開",
        title: "記事の公開予定",
        day: "12月7日",
        time: "終日",
        place: "公開スケジュール",
        attendees: "編集チーム",
        summary: "公開待ちの記事2件を予定しています",
        href: "/admin/calendar/?project=atlas",
      },
    ],
    members: [
      {
        genre: "メンバー対応",
        name: "担当A",
        role: "運営リーダー",
        focus: "応募・メンバー対応",
      },
      {
        genre: "記事制作",
        name: "担当B",
        role: "編集担当",
        focus: "記事レビュー",
      },
      {
        genre: "記事制作",
        name: "あなた",
        role: "運営メンバー",
        focus: "記事制作",
      },
    ],
  },
  {
    id: "seminar-platform",
    areaId: "learning-content",
    name: "ゼミプラットフォーム",
    description: "ゼミの企画、参加者案内、当日の運営",
    lead: "ゼミ運営チーム",
    progress: 54,
    projectHref: "/admin/semi-platform/",
    taskHref: "/admin/operations/?project=seminar-platform",
    calendarHref: "/admin/calendar/?project=seminar-platform",
    managementHref: "/admin/manage/?project=seminar-platform",
    tasks: [
      {
        id: "seminar-review-plan",
        genre: "企画・審査",
        title: "次回ゼミ企画の審査コメントを確認",
        status: "確認待ち",
        assignee: "担当C",
        due: "明日",
        summary: "審査コメントを整理し、企画担当へ共有する",
        updated: "今日 09:25",
        href: "/admin/operations/?project=seminar-platform",
      },
      {
        id: "seminar-invitation",
        genre: "参加者対応",
        title: "参加者向け案内を確定",
        status: "進行中",
        assignee: "担当D",
        due: "12月8日",
        summary: "日時と参加方法を確認して案内文を確定する",
        updated: "昨日 14:10",
        href: "/admin/operations/?project=seminar-platform",
      },
      {
        id: "seminar-materials",
        genre: "教材・資料",
        title: "次回ゼミ資料を更新",
        status: "未着手",
        assignee: "あなた",
        due: "12月10日",
        summary: "担当講師から届いた資料を一覧へ反映する",
        updated: "昨日 11:30",
        href: "/admin/operations/?project=seminar-platform",
      },
    ],
    events: [
      {
        id: "seminar-planning",
        genre: "企画・調整",
        title: "ゼミ企画ミーティング",
        day: "明日",
        time: "18:00",
        place: "オンライン",
        attendees: "ゼミ運営チーム",
        summary: "次回企画と参加者案内を確認する",
        href: "/admin/calendar/?project=seminar-platform",
      },
      {
        id: "seminar-session",
        genre: "ゼミ運営",
        title: "次回ゼミ",
        day: "12月10日",
        time: "19:00",
        place: "オンライン",
        attendees: "参加者・運営メンバー",
        summary: "当日の進行と資料を確認する予定です",
        href: "/admin/calendar/?project=seminar-platform",
      },
    ],
    members: [
      {
        genre: "企画・審査",
        name: "担当C",
        role: "企画担当",
        focus: "企画審査",
      },
      {
        genre: "参加者対応",
        name: "担当D",
        role: "運営担当",
        focus: "参加者案内",
      },
      {
        genre: "教材・資料",
        name: "あなた",
        role: "運営メンバー",
        focus: "資料更新",
      },
    ],
  },
  {
    id: "student-council-exchange",
    areaId: "community-events",
    name: "日本生徒会協会",
    description: "生徒会同士の交流と企画運営",
    lead: "交流事業チーム",
    progress: 76,
    projectHref: "/admin/student-council/",
    taskHref: "/admin/operations/?project=student-council-exchange",
    calendarHref: "/admin/calendar/?project=student-council-exchange",
    managementHref: "/admin/manage/?project=student-council-exchange",
    tasks: [
      {
        id: "council-event-copy",
        genre: "開催準備",
        title: "交流会の開催案内を確認",
        status: "確認待ち",
        assignee: "担当E",
        due: "今日",
        summary: "対象校、申込方法、開催時刻を確認する",
        updated: "今日 08:50",
        href: "/admin/operations/?project=student-council-exchange",
      },
      {
        id: "council-participants",
        genre: "参加校対応",
        title: "参加校の回答を整理",
        status: "進行中",
        assignee: "担当F",
        due: "12月8日",
        summary: "参加人数と当日の連絡先をまとめる",
        updated: "昨日 17:05",
        href: "/admin/operations/?project=student-council-exchange",
      },
      {
        id: "council-agenda",
        genre: "当日進行",
        title: "当日の進行表を作成",
        status: "未着手",
        assignee: "あなた",
        due: "12月9日",
        summary: "交流プログラムの順序と所要時間を確認する",
        updated: "昨日 12:40",
        href: "/admin/operations/?project=student-council-exchange",
      },
    ],
    events: [
      {
        id: "council-prep",
        genre: "交流企画",
        title: "交流会の事前確認",
        day: "12月8日",
        time: "17:30",
        place: "オンライン",
        attendees: "交流事業チーム",
        summary: "参加校と当日の役割分担を確認する",
        href: "/admin/calendar/?project=student-council-exchange",
      },
      {
        id: "council-event",
        genre: "交流企画",
        title: "生徒会交流会",
        day: "12月12日",
        time: "13:00",
        place: "会場・オンライン",
        attendees: "参加校・運営メンバー",
        summary: "各校の活動共有と交流を行う予定です",
        href: "/admin/calendar/?project=student-council-exchange",
      },
    ],
    members: [
      { genre: "開催企画", name: "担当E", role: "企画担当", focus: "開催案内" },
      {
        genre: "参加校対応",
        name: "担当F",
        role: "連絡担当",
        focus: "参加校との調整",
      },
      {
        genre: "当日運営",
        name: "あなた",
        role: "運営メンバー",
        focus: "当日の進行",
      },
    ],
  },
  {
    id: "thinking-cafe",
    areaId: "community-events",
    name: "考えるカフェ",
    description: "対話イベントとコミュニティの運営",
    lead: "カフェ運営チーム",
    progress: 41,
    projectHref: "/admin/thinking-cafe/",
    taskHref: "/admin/operations/?project=thinking-cafe",
    calendarHref: "/admin/calendar/?project=thinking-cafe",
    managementHref: "/admin/manage/?project=thinking-cafe",
    tasks: [
      {
        id: "cafe-speaker",
        genre: "登壇者・企画",
        title: "次回トークの登壇者を確定",
        status: "調整中",
        assignee: "担当G",
        due: "明日",
        summary: "候補者の回答を確認し、当日の役割を決める",
        updated: "今日 09:05",
        href: "/admin/operations/?project=thinking-cafe",
      },
      {
        id: "cafe-form",
        genre: "申込・案内",
        title: "申込フォームの表示を確認",
        status: "進行中",
        assignee: "あなた",
        due: "12月7日",
        summary: "スマートフォン表示と案内文を確認する",
        updated: "昨日 15:30",
        href: "/admin/operations/?project=thinking-cafe",
      },
      {
        id: "cafe-followup",
        genre: "申込・案内",
        title: "前回参加者への案内を準備",
        status: "未着手",
        assignee: "担当H",
        due: "12月9日",
        summary: "次回日程とテーマを案内する準備をする",
        updated: "昨日 10:20",
        href: "/admin/operations/?project=thinking-cafe",
      },
    ],
    events: [
      {
        id: "cafe-planning",
        genre: "運営会議",
        title: "カフェ運営ミーティング",
        day: "今日",
        time: "20:00",
        place: "オンライン",
        attendees: "カフェ運営チーム",
        summary: "次回のテーマと告知内容を決める予定です",
        href: "/admin/calendar/?project=thinking-cafe",
      },
      {
        id: "cafe-talk",
        genre: "対話イベント",
        title: "考えるカフェ・対話会",
        day: "12月13日",
        time: "14:00",
        place: "会場・オンライン",
        attendees: "登壇者・参加者",
        summary: "参加者とテーマについて対話する予定です",
        href: "/admin/calendar/?project=thinking-cafe",
      },
    ],
    members: [
      {
        genre: "登壇者・企画",
        name: "担当G",
        role: "企画担当",
        focus: "登壇者調整",
      },
      {
        genre: "参加者対応",
        name: "担当H",
        role: "参加者担当",
        focus: "告知・案内",
      },
      {
        genre: "申込管理",
        name: "あなた",
        role: "運営メンバー",
        focus: "申込フォーム",
      },
    ],
  },
  {
    id: "secretariat",
    areaId: "organization-operations",
    name: "運営事務局",
    description: "全体の調整、定例、メンバー対応",
    lead: "事務局",
    progress: 83,
    projectHref: "/admin/secretariat/",
    taskHref: "/admin/operations/?project=secretariat",
    calendarHref: "/admin/calendar/?project=secretariat",
    managementHref: "/admin/manage/?project=secretariat",
    tasks: [
      {
        id: "secretariat-agenda",
        genre: "定例・調整",
        title: "次回定例の議題をまとめる",
        status: "進行中",
        assignee: "あなた",
        due: "12月8日",
        summary: "各プロジェクトから届いた共有事項を整理する",
        updated: "今日 08:30",
        href: "/admin/operations/?project=secretariat",
      },
      {
        id: "secretariat-profile",
        genre: "メンバー対応",
        title: "メンバー情報の変更を確認",
        status: "承認待ち",
        assignee: "担当I",
        due: "今日",
        summary: "プロフィール変更内容を確認する",
        updated: "今日 07:55",
        href: "/admin/profile-requests/",
      },
      {
        id: "secretariat-report",
        genre: "記録・報告",
        title: "月次運営レポートを更新",
        status: "未着手",
        assignee: "担当J",
        due: "12月12日",
        summary: "各プロジェクトの状況と次月の予定を集約する",
        updated: "昨日 18:15",
        href: "/admin/operations/?project=secretariat",
      },
    ],
    events: [
      {
        id: "secretariat-standup",
        genre: "定例・調整",
        title: "運営定例",
        day: "明日",
        time: "10:30",
        place: "オンライン",
        attendees: "各プロジェクト担当",
        summary: "全体共有と今週の優先事項を確認する",
        href: "/admin/calendar/?project=secretariat",
      },
      {
        id: "secretariat-planning",
        genre: "記録・報告",
        title: "月次計画の確認",
        day: "12月11日",
        time: "18:00",
        place: "オンライン",
        attendees: "事務局",
        summary: "次月の予定と運営体制を確認する予定です",
        href: "/admin/calendar/?project=secretariat",
      },
    ],
    members: [
      {
        genre: "メンバー対応",
        name: "担当I",
        role: "メンバー担当",
        focus: "プロフィール承認",
      },
      {
        genre: "記録・報告",
        name: "担当J",
        role: "運営担当",
        focus: "月次レポート",
      },
      {
        genre: "全体調整",
        name: "あなた",
        role: "運営メンバー",
        focus: "全体調整",
      },
    ],
  },
];
