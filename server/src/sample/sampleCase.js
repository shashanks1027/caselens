// A fictional, fully analysed case so new users can explore CaseLens without uploading
// anything or spending API credits. Every quote below appears verbatim on the cited page
// (test/sample.test.js checks this).

export const SAMPLE_CASE = {
  title: 'Sample: State v. Vikram Sethi',
  description:
    'Fictional sample case. Deepak Arora was fatally stabbed near the Sector 9 market in Navpur on the night of 12 January 2025. Vikram Sethi, with whom he had a money dispute, is the suspect.',
  jurisdiction: 'India (BNS)',
  charges: 'Murder, s.103(1) BNS',
};

// Documents in upload order: they become D1..D4 in the analyses below
export const SAMPLE_DOCUMENTS = [
  {
    filename: 'fir-0012-2025.pdf',
    pages: [
      `FIRST INFORMATION REPORT
Police Station: Sector 9, Navpur
FIR No. 0012/2025
Date and time of report: 12 January 2025, 23:40
Informant: Anil Arora, brother of the deceased

Statement of the informant:
At about 22:50 I received a phone call from a shopkeeper that my brother Deepak Arora was lying injured near the Sector 9 market. I reached the spot by 23:05 and found him bleeding from the stomach. He was taken to City Hospital, where the doctors declared him dead.

My brother had a dispute with Vikram Sethi over a loan of Rs 2,00,000. Two weeks ago Vikram had threatened him in front of me, saying "You will regret this."`,
      `Offence: Murder, section 103(1) BNS
Suspect: Vikram Sethi, aged about 34, resident of Block C, Navpur
Investigating officer: SI Kavita Rane

The informant states he did not see the incident himself.`,
    ],
    extraction: {
      documentType: 'FIR',
      title: 'FIR 0012/2025, Sector 9 police station',
      documentDate: '2025-01-12',
      author: 'Anil Arora (informant); SI Kavita Rane',
      summary:
        "Anil Arora reports that his brother Deepak was found stabbed near the Sector 9 market late on 12 January 2025 and died at City Hospital. He names Vikram Sethi as a suspect because of a Rs 2,00,000 loan dispute and an earlier threat. He did not witness the incident.",
      people: [
        { name: 'Anil Arora', role: 'informant', description: "Brother of the deceased; reported the incident but did not witness it." },
        { name: 'Deepak Arora', role: 'victim', description: 'Found bleeding from the stomach near the Sector 9 market; declared dead at City Hospital.' },
        { name: 'Vikram Sethi', role: 'accused', description: 'Named as the suspect; had a loan dispute with the deceased.' },
        { name: 'SI Kavita Rane', role: 'investigating officer', description: 'Investigating officer for FIR 0012/2025.' },
      ],
      events: [
        { date: '2024-12-29', time: null, approximate: true, description: 'Vikram Sethi allegedly threatens Deepak Arora over the loan: "You will regret this."', location: null, people: ['Vikram Sethi', 'Deepak Arora', 'Anil Arora'], source: 'Anil Arora (informant)', page: 1 },
        { date: '2025-01-12', time: '22:50', approximate: true, description: 'Anil Arora gets a call from a shopkeeper that Deepak is lying injured near the Sector 9 market.', location: 'Sector 9 market', people: ['Anil Arora'], source: 'Anil Arora (informant)', page: 1 },
        { date: '2025-01-12', time: '23:05', approximate: true, description: 'Anil reaches the spot and finds Deepak bleeding from the stomach; Deepak is taken to City Hospital and declared dead.', location: 'Sector 9 market', people: ['Anil Arora', 'Deepak Arora'], source: 'Anil Arora (informant)', page: 1 },
        { date: '2025-01-12', time: '23:40', approximate: false, description: 'FIR 0012/2025 registered for murder under s.103(1) BNS.', location: 'Sector 9 police station', people: ['Anil Arora'], source: 'FIR', page: 1 },
      ],
      statements: [
        { speaker: 'Anil Arora', claim: 'A shopkeeper phoned him at about 22:50 to say Deepak was lying injured.', quote: 'At about 22:50 I received a phone call from a shopkeeper', page: 1 },
        { speaker: 'Anil Arora', claim: 'Vikram Sethi threatened Deepak about two weeks earlier, in front of Anil.', quote: 'Vikram had threatened him in front of me', page: 1 },
        { speaker: 'Anil Arora', claim: 'He did not see the incident himself.', quote: 'did not see the incident himself', page: 2 },
      ],
      evidence: [],
    },
  },
  {
    filename: 'statement-ramesh-yadav.pdf',
    pages: [
      `STATEMENT OF WITNESS
Name: Ramesh Yadav, aged 51, tea stall owner, Sector 9 market
Recorded by SI Kavita Rane on 13 January 2025

I run a tea stall at the corner of Sector 9 market. On 12 January 2025 at about 9:15 in the night I saw Deepak Arora, who often comes to my stall, arguing with a man near the medical shop. I know that man by face as Vikram Sethi, as he lives in Block C. Vikram was wearing a red jacket.

The argument was loud. I heard Vikram say "Give my money back today."`,
      `After a few minutes I saw Vikram run towards the bus stand. I did not see any knife in his hand. I closed my stall at about 9:45 and went home, so I did not see Deepak fall.

The street light near the medical shop was not working that night.`,
    ],
    extraction: {
      documentType: 'Witness statement',
      title: 'Statement of Ramesh Yadav (eyewitness)',
      documentDate: '2025-01-13',
      author: 'Ramesh Yadav; recorded by SI Kavita Rane',
      summary:
        'Ramesh Yadav, a tea stall owner, says that at about 9:15 pm he saw Deepak Arora arguing with Vikram Sethi, whom he knows by face, near the medical shop. Vikram wore a red jacket, demanded his money back and then ran towards the bus stand. Ramesh saw no knife and left at about 9:45, before Deepak fell. The street light there was not working.',
      people: [
        { name: 'Ramesh Yadav', role: 'eyewitness', description: 'Tea stall owner who saw the argument and knows the accused by face.' },
        { name: 'Deepak Arora', role: 'victim', description: 'Seen arguing near the medical shop at about 9:15 pm.' },
        { name: 'Vikram Sethi', role: 'accused', description: 'Identified by Ramesh as the man arguing with Deepak, wearing a red jacket.' },
      ],
      events: [
        { date: '2025-01-12', time: '21:15', approximate: true, description: 'Ramesh sees Deepak Arora arguing loudly with Vikram Sethi near the medical shop; Vikram, in a red jacket, demands his money back.', location: 'Near the medical shop, Sector 9 market', people: ['Deepak Arora', 'Vikram Sethi'], source: 'Ramesh Yadav', page: 1 },
        { date: '2025-01-12', time: '21:20', approximate: true, description: 'A few minutes later Ramesh sees Vikram run towards the bus stand. He sees no knife.', location: 'Sector 9 market, towards the bus stand', people: ['Vikram Sethi'], source: 'Ramesh Yadav', page: 2 },
        { date: '2025-01-12', time: '21:45', approximate: true, description: 'Ramesh closes his stall and goes home; he does not see Deepak fall.', location: 'Sector 9 market', people: ['Ramesh Yadav'], source: 'Ramesh Yadav', page: 2 },
      ],
      statements: [
        { speaker: 'Ramesh Yadav', claim: 'Saw Deepak arguing with a man at about 9:15 pm.', quote: 'at about 9:15 in the night I saw Deepak Arora', page: 1 },
        { speaker: 'Ramesh Yadav', claim: 'The man was Vikram Sethi, wearing a red jacket.', quote: 'Vikram was wearing a red jacket', page: 1 },
        { speaker: 'Ramesh Yadav', claim: 'Vikram demanded his money back.', quote: 'Give my money back today.', page: 1 },
        { speaker: 'Ramesh Yadav', claim: 'Vikram ran towards the bus stand.', quote: 'I saw Vikram run towards the bus stand', page: 2 },
        { speaker: 'Ramesh Yadav', claim: 'He saw no knife.', quote: 'I did not see any knife in his hand', page: 2 },
        { speaker: 'Ramesh Yadav', claim: 'The street light near the medical shop was not working.', quote: 'The street light near the medical shop was not working that night', page: 2 },
      ],
      evidence: [],
    },
  },
  {
    filename: 'statement-sunita-joshi.pdf',
    pages: [
      `STATEMENT OF WITNESS
Name: Sunita Joshi, aged 43, resident of flat 12, Sector 9 market building
Recorded by SI Kavita Rane on 13 January 2025

On the night of 12 January 2025, at around 10:30, I heard a man shouting for help below my window. I looked down from my balcony and saw a man in a dark blue jacket running away towards the park, not towards the bus stand. I could not see his face because it was dark.

A few minutes later I saw a man lying on the road near the medical shop. I called out to the shopkeepers and someone called the police.`,
    ],
    extraction: {
      documentType: 'Witness statement',
      title: 'Statement of Sunita Joshi (neighbour)',
      documentDate: '2025-01-13',
      author: 'Sunita Joshi; recorded by SI Kavita Rane',
      summary:
        'Sunita Joshi heard a man shouting for help at around 10:30 pm and saw a man in a dark blue jacket running towards the park. She could not see his face. Minutes later she saw a man lying near the medical shop and raised the alarm.',
      people: [
        { name: 'Sunita Joshi', role: 'witness', description: 'Neighbour who heard shouting and saw a man run towards the park.' },
      ],
      events: [
        { date: '2025-01-12', time: '22:30', approximate: true, description: 'Sunita hears a man shouting for help and sees a man in a dark blue jacket running towards the park.', location: 'Below flat 12, Sector 9 market building', people: [], source: 'Sunita Joshi', page: 1 },
        { date: '2025-01-12', time: '22:35', approximate: true, description: 'Sunita sees a man lying on the road near the medical shop and alerts the shopkeepers; someone calls the police.', location: 'Near the medical shop, Sector 9 market', people: [], source: 'Sunita Joshi', page: 1 },
      ],
      statements: [
        { speaker: 'Sunita Joshi', claim: 'Heard a man shouting for help at around 10:30 pm.', quote: 'at around 10:30, I heard a man shouting for help', page: 1 },
        { speaker: 'Sunita Joshi', claim: 'The man running away wore a dark blue jacket and ran towards the park.', quote: 'a man in a dark blue jacket running away towards the park', page: 1 },
        { speaker: 'Sunita Joshi', claim: 'She could not see his face.', quote: 'I could not see his face because it was dark', page: 1 },
      ],
      evidence: [],
    },
  },
  {
    filename: 'postmortem-deepak-arora.pdf',
    pages: [
      `POST-MORTEM REPORT
City Hospital, Navpur
Deceased: Deepak Arora, male, aged 38
Examined by Dr. Meera Iyer on 13 January 2025 at 10:00

External injuries:
1. A single stab wound on the left side of the abdomen, 3 cm long and 11 cm deep, caused by a sharp single-edged weapon.
2. Minor abrasions on both palms, consistent with a fall.

No defence wounds were found on the hands or forearms.`,
      `Opinion:
The cause of death is haemorrhagic shock due to the stab wound to the abdomen.
The time of death is estimated to be between 22:00 and 23:00 on 12 January 2025.
The injury is sufficient in the ordinary course of nature to cause death.`,
    ],
    extraction: {
      documentType: 'Post-mortem report',
      title: 'Post-mortem report on Deepak Arora',
      documentDate: '2025-01-13',
      author: 'Dr. Meera Iyer, City Hospital',
      summary:
        'Deepak Arora died of haemorrhagic shock from a single deep stab wound to the left abdomen made by a single-edged weapon. There were no defence wounds. Death is estimated between 22:00 and 23:00 on 12 January 2025, and the injury was sufficient in the ordinary course of nature to cause death.',
      people: [
        { name: 'Dr. Meera Iyer', role: 'doctor', description: 'Conducted the post-mortem examination.' },
        { name: 'Deepak Arora', role: 'victim', description: 'Died of a single stab wound to the abdomen.' },
      ],
      events: [
        { date: '2025-01-12', time: '22:00', approximate: true, description: 'Estimated time of death: between 22:00 and 23:00.', location: null, people: ['Deepak Arora'], source: 'Dr. Meera Iyer (post-mortem)', page: 2 },
        { date: '2025-01-13', time: '10:00', approximate: false, description: 'Post-mortem examination of Deepak Arora at City Hospital.', location: 'City Hospital, Navpur', people: ['Dr. Meera Iyer', 'Deepak Arora'], source: 'Dr. Meera Iyer (post-mortem)', page: 1 },
      ],
      statements: [
        { speaker: 'Dr. Meera Iyer', claim: 'A single stab wound to the left abdomen.', quote: 'A single stab wound on the left side of the abdomen', page: 1 },
        { speaker: 'Dr. Meera Iyer', claim: 'No defence wounds.', quote: 'No defence wounds were found on the hands or forearms', page: 1 },
        { speaker: 'Dr. Meera Iyer', claim: 'Cause of death was haemorrhagic shock from the stab wound.', quote: 'haemorrhagic shock due to the stab wound to the abdomen', page: 2 },
        { speaker: 'Dr. Meera Iyer', claim: 'Death occurred between 22:00 and 23:00.', quote: 'between 22:00 and 23:00 on 12 January 2025', page: 2 },
      ],
      evidence: [
        { item: 'Stab wound', description: 'Single wound, 3 cm long and 11 cm deep, on the left abdomen, made by a sharp single-edged weapon.', page: 1 },
      ],
    },
  },
];

const c = (doc, page, quote) => ({ doc, page, quote });

export const SAMPLE_ANALYSES = {
  contradictions: {
    summary:
      'The witnesses agree that there was a confrontation near the medical shop, but disagree on when it happened, what the man was wearing and which way he ran. Together these weaken the only identification of Vikram Sethi.',
    contradictions: [
      {
        title: 'Time of the confrontation: 9:15 pm vs 10:30 pm',
        category: 'timeline',
        severity: 'high',
        explanation:
          'Ramesh Yadav puts the argument at about 9:15 pm and says he left by 9:45. Sunita Joshi heard shouting for help at around 10:30, and the post-mortem estimates death between 22:00 and 23:00. If Ramesh has the time right, the man he saw left about an hour before the attack.',
        statements: [
          { ...c('D2', 1, 'at about 9:15 in the night I saw Deepak Arora'), speaker: 'Ramesh Yadav' },
          { ...c('D3', 1, 'at around 10:30, I heard a man shouting for help'), speaker: 'Sunita Joshi' },
          { ...c('D4', 2, 'between 22:00 and 23:00 on 12 January 2025'), speaker: 'Dr. Meera Iyer' },
        ],
        possibleReconciliation: 'Ramesh may have seen an earlier argument, with the stabbing happening later; or one witness has misjudged the time.',
        followUp: "Get call records for the 22:50 call to Anil Arora, and any CCTV near the bus stand and the park between 21:00 and 23:00.",
      },
      {
        title: 'Jacket colour: red vs dark blue',
        category: 'identity',
        severity: 'high',
        explanation: 'Ramesh says Vikram wore a red jacket; the man Sunita saw running away wore a dark blue one.',
        statements: [
          { ...c('D2', 1, 'Vikram was wearing a red jacket'), speaker: 'Ramesh Yadav' },
          { ...c('D3', 1, 'a man in a dark blue jacket running away towards the park'), speaker: 'Sunita Joshi' },
        ],
        possibleReconciliation: 'The street light was out, so colours may have been hard to judge; or the two witnesses saw different men.',
        followUp: "Search the accused's home for both jackets, and ask each witness how well lit the spot was.",
      },
      {
        title: 'Direction of flight: bus stand vs park',
        category: 'location',
        severity: 'medium',
        explanation: 'Ramesh saw Vikram run towards the bus stand; Sunita is specific that the man ran towards the park and not the bus stand.',
        statements: [
          { ...c('D2', 2, 'I saw Vikram run towards the bus stand'), speaker: 'Ramesh Yadav' },
          { ...c('D3', 1, 'running away towards the park, not towards the bus stand'), speaker: 'Sunita Joshi' },
        ],
        possibleReconciliation: 'Consistent with two separate incidents an hour apart.',
        followUp: 'Visit the scene to check sight lines from the tea stall and from flat 12.',
      },
    ],
  },
  legalMapping: {
    jurisdictionAssumed: 'India, Bharatiya Nyaya Sanhita 2023 (stated in the case details; the FIR cites s.103(1) BNS).',
    offences: [
      {
        offence: 'Murder, s.103(1) BNS (as defined in s.101)',
        basis: 'Charged in the FIR',
        elements: [
          {
            element: 'The death of Deepak Arora',
            status: 'supported',
            analysis: 'The post-mortem report records death from haemorrhagic shock caused by the stab wound.',
            evidence: [c('D4', 2, 'haemorrhagic shock due to the stab wound to the abdomen')],
          },
          {
            element: 'The death was caused by an act of the accused',
            status: 'partially supported',
            analysis:
              'Only Ramesh Yadav places Vikram Sethi with the deceased, and at about 9:15 pm, roughly an hour before the estimated time of death. He saw no knife and the street light was out. Sunita Joshi could not see the face of the man who ran away.',
            evidence: [
              c('D2', 1, 'at about 9:15 in the night I saw Deepak Arora'),
              c('D2', 2, 'I did not see any knife in his hand'),
              c('D3', 1, 'I could not see his face because it was dark'),
            ],
          },
          {
            element: 'Intention to cause death, or bodily injury sufficient in the ordinary course of nature to cause death',
            status: 'partially supported',
            analysis:
              'A deep stab wound to the abdomen that is sufficient to cause death supports the required intention, if the accused is shown to be the attacker. The loan dispute and the earlier threat suggest motive.',
            evidence: [
              c('D4', 2, 'The injury is sufficient in the ordinary course of nature to cause death'),
              c('D1', 1, 'Vikram had threatened him in front of me'),
            ],
          },
        ],
        assessment:
          'The death and the seriousness of the injury are well established. The evidence that Vikram Sethi was the attacker rests on one witness whose timing, description and lighting are all open to challenge, so the case on identity is weak on this material.',
      },
    ],
    defences: [
      {
        defence: 'Mistaken identity',
        analysis: 'Poor lighting, the conflicting jacket colours and the different directions of flight all suggest the witnesses may not have seen the same man.',
        evidence: [
          c('D2', 2, 'The street light near the medical shop was not working that night'),
          c('D3', 1, 'a man in a dark blue jacket running away towards the park'),
        ],
      },
      {
        defence: 'Alibi for the time of the attack',
        analysis: "If Vikram can account for his whereabouts between 22:00 and 23:00, Ramesh's evidence (about 9:15 pm) does not place him at the scene when the post-mortem says the death occurred.",
        evidence: [c('D4', 2, 'between 22:00 and 23:00 on 12 January 2025')],
      },
    ],
    evidentiaryGaps: [
      'No weapon has been recovered.',
      'No test identification parade was held for Ramesh Yadav.',
      'No CCTV footage from the market, the bus stand or the park.',
      "No forensic examination of the accused's clothing.",
      'No call records for the 22:50 call reported in the FIR.',
      'The shopkeeper who phoned Anil Arora has not been identified or examined.',
    ],
  },
  brief: {
    caption: 'State v. Vikram Sethi: murder of Deepak Arora, Sector 9 market, Navpur, 12 January 2025 (fictional sample)',
    overview:
      "Deepak Arora, 38, died of a single stab wound to the abdomen near the Sector 9 market in Navpur on the night of 12 January 2025. Vikram Sethi, who had a dispute with him over a Rs 2,00,000 loan, is named as the suspect. The case against him rests on one eyewitness who saw the two arguing about an hour before the estimated time of death. No weapon has been recovered.",
    parties: [
      { name: 'Deepak Arora', role: 'Deceased', notes: 'Aged 38; died of a stab wound to the abdomen.' },
      { name: 'Vikram Sethi', role: 'Accused', notes: 'Aged about 34, Block C; loan dispute with the deceased.' },
      { name: 'Anil Arora', role: 'Informant', notes: 'Brother of the deceased; did not see the incident.' },
      { name: 'Ramesh Yadav', role: 'Eyewitness', notes: 'Tea stall owner; knows the accused by face.' },
      { name: 'Sunita Joshi', role: 'Witness', notes: 'Neighbour; heard shouting, could not see a face.' },
      { name: 'Dr. Meera Iyer', role: 'Medical witness', notes: 'Conducted the post-mortem.' },
      { name: 'SI Kavita Rane', role: 'Investigating officer', notes: 'Recorded the witness statements.' },
    ],
    keyFacts: [
      { point: 'Death was caused by a single deep stab wound to the left abdomen, with no defence wounds.', citations: [c('D4', 1, 'A single stab wound on the left side of the abdomen'), c('D4', 1, 'No defence wounds were found on the hands or forearms')] },
      { point: 'Death is estimated between 22:00 and 23:00.', citations: [c('D4', 2, 'between 22:00 and 23:00 on 12 January 2025')] },
      { point: 'Ramesh Yadav saw Deepak arguing with Vikram at about 9:15 pm, with Vikram demanding money.', citations: [c('D2', 1, 'at about 9:15 in the night I saw Deepak Arora'), c('D2', 1, 'Give my money back today.')] },
      { point: 'Sunita Joshi heard cries for help at around 10:30 pm and saw a man in a dark blue jacket run towards the park.', citations: [c('D3', 1, 'at around 10:30, I heard a man shouting for help')] },
    ],
    chronology: [
      { date: 'c. 29 Dec 2024', event: 'Vikram allegedly threatens Deepak over the loan.', citations: [c('D1', 1, 'Vikram had threatened him in front of me')] },
      { date: '12 Jan 2025, c. 21:15', event: 'Argument near the medical shop (Ramesh Yadav).', citations: [c('D2', 1, 'at about 9:15 in the night I saw Deepak Arora')] },
      { date: '12 Jan 2025, c. 22:30', event: 'Shouts for help; a man in a dark blue jacket runs towards the park (Sunita Joshi).', citations: [c('D3', 1, 'at around 10:30, I heard a man shouting for help')] },
      { date: '12 Jan 2025, c. 22:50', event: 'Anil Arora is told Deepak is lying injured.', citations: [c('D1', 1, 'At about 22:50 I received a phone call from a shopkeeper')] },
      { date: '12 Jan 2025, 23:40', event: 'FIR registered.', citations: [] },
    ],
    prosecutionPoints: [
      { point: 'Motive: a loan dispute and a prior threat.', citations: [c('D1', 1, 'Vikram had threatened him in front of me')] },
      { point: 'The eyewitness knew the accused by face before the incident.', citations: [] },
      { point: 'The injury was sufficient in the ordinary course of nature to cause death.', citations: [c('D4', 2, 'The injury is sufficient in the ordinary course of nature to cause death')] },
    ],
    defencePoints: [
      { point: 'The argument Ramesh saw was about an hour before the estimated time of death.', citations: [c('D2', 1, 'at about 9:15 in the night I saw Deepak Arora'), c('D4', 2, 'between 22:00 and 23:00 on 12 January 2025')] },
      { point: 'The two witnesses describe different jackets and different directions of flight.', citations: [c('D2', 1, 'Vikram was wearing a red jacket'), c('D3', 1, 'a man in a dark blue jacket running away towards the park')] },
      // Two deliberate slips of the kind Claude sometimes makes, so the sample shows how quote
      // checking flags them: a wrong page (the quote is on p.2) and a reworded quote
      { point: 'Poor lighting at the scene, and no knife was seen.', citations: [c('D2', 1, 'The street light near the medical shop was not working that night'), c('D2', 2, 'I did not see a knife in his hands')] },
    ],
    openQuestions: [
      'Where was Vikram Sethi between 22:00 and 23:00?',
      'Who was the shopkeeper who phoned Anil Arora, and what did they see?',
      'Did anyone else see the man in the dark blue jacket?',
    ],
    nextSteps: [
      'Record a statement from the shopkeeper who made the 22:50 call.',
      'Collect CCTV from the market, the bus stand and the park.',
      "Seize and examine the accused's jackets for blood.",
      'Hold a test identification parade for Ramesh Yadav.',
    ],
  },
};

// One question already answered on the Ask tab, to show cited answers without an API call
export const SAMPLE_CHAT = {
  question: 'What time does each witness put the incident at?',
  answer: `The witnesses give times about an hour apart:

- **Ramesh Yadav** saw Deepak arguing with Vikram at about 9:15 pm, and closed his stall at about 9:45 [1][2].
- **Sunita Joshi** heard a man shouting for help at around 10:30 pm [3].
- The **post-mortem** puts the time of death between 22:00 and 23:00 [4].

So the argument Ramesh describes happened roughly an hour before the estimated time of death.`,
  citations: [
    { n: 1, doc: 'D2', page: 1, excerpt: 'On 12 January 2025 at about 9:15 in the night I saw Deepak Arora' },
    { n: 2, doc: 'D2', page: 2, excerpt: 'I closed my stall at about 9:45 and went home' },
    { n: 3, doc: 'D3', page: 1, excerpt: 'at around 10:30, I heard a man shouting for help below my window' },
    { n: 4, doc: 'D4', page: 2, excerpt: 'The time of death is estimated to be between 22:00 and 23:00 on 12 January 2025' },
  ],
};
