---
title: "The forest already has a tiger alarm. AI is learning to hear it."
date: 2027-01-01
slug: ai-tiger-warning-deer-alarm-calls-nepal
summary: A pilot in Bardiya taught small sensors to hear the bark that warns of a tiger. It worked well enough to be interesting, and not well enough to be trusted yet.
draft: false
authors:
  - sanjeeb-bhattarai
keywords:
  - Bioacoustics
  - Human-Tiger Coexistence
  - Community Forestry
---

**The idea in one line:** in a community forest beside Bardiya National Park, ten small solar-powered sensors learned to recognise the bark of a frightened deer, a sound that may mean a tiger is near. What happened next says as much about people as it does about artificial intelligence.

A sharp bark cuts through the sal forest. Then another. A herd of chital, the spotted deer of the Tarai, has stopped feeding, and every head points the same way.

Many people who grew up beside this forest know what to do. Stop. Listen. Think again about the path ahead.

“When chital repeatedly call out, we know there may be a tiger or leopard nearby,” Thenghchu Tharu, a forest guard at Dalla Community Forest in Bardiya, [told Mongabay](https://news.mongabay.com/2026/10/in-nepal-ai-builds-on-local-knowledge-to-help-prevent-tiger-attacks/) in October 2026.

Tigers are hard to hear because they call so rarely. Their prey are not quiet at all. So a team of researchers asked a simple question: could a cheap machine learn to listen for the deer, and pass the warning on?

## Why this matters now

Nepal’s tiger recovery is one of the world’s great conservation successes. The country had 121 tigers in 2009. The census released in July 2026 counted [a record 429](https://kathmandupost.com/national/2026/07/30/habitat-concerns-grow-as-nepal-counts-a-record-429-tigers).

Many of those tigers live close to people who depend on the forest. A study published in August 2026 examined [245 tiger attacks on people in Nepal between 2010 and 2024](https://pmc.ncbi.nlm.nih.gov/articles/PMC13478372/). In those attacks, 141 people died.

The details matter for anyone designing a warning system:

- More than 90% of attacks happened inside forests.
- About 69% happened in buffer zones, the areas around parks where communities use the forest. Only about 6.5% happened inside national parks.
- More than half happened while people were collecting fodder or firewood.
- Men were attacked more often, but women were more likely to die when attacked.

This is not mainly a story of tigers walking into villages. It is a story of people entering shared forest to do ordinary work. The useful question is therefore very local: *is it wise to go to that patch of forest this morning?*

## A forest that already talks

Prey animals warn each other, and they listen across species. In India’s Kanha Tiger Reserve, a [1989 study](https://www.ndm.ox.ac.uk/publication/20122) found that chital and langur monkeys respond to each other’s alarm behaviour. Villagers, nature guides and forest guards have long listened in too.

The new idea is not that alarm calls carry information. It is that a machine might listen in many places at once, all day, and draw a map.

First, the researchers needed to know what actually makes the animals call. So one of them put on a fake tiger skin and approached chital, rhesus macaques and grey langurs in the forests of Dalla and Khata. For comparison, the same person also approached without the costume.

The results were clear, though the numbers were small. In all 14 completed approaches with the tiger costume, the animals gave alarm calls. In 35 approaches without it, only one group did, with a single short call.

There was a catch. The team attempted 79 approaches, and in 30 of them the animals ran away silently before the test could be completed. Remember that number. It matters later.

## How an AI tiger warning system listens

The [study](https://ora.ox.ac.uk/objects/uuid:05039b04-7db3-4a55-b554-b4a1e1b4b07f), led by Arik Kershenbaum of the University of Cambridge, was published in *Remote Sensing in Ecology and Conservation* in February 2026. The system works in five steps.

1. **Hear.** Ten recorders, about 160 metres apart on average, listened in Dalla Community Forest from December 2024 to March 2025. Each unit cost about US$60 and ran on a small solar panel with a backup battery.
2. **Turn sound into a picture.** The device converts sound into a tiny image of pitch over time. It looks only at a band from about 600 to 1,400 hertz, which covers chital alarm calls.
3. **Recognise.** A very small neural network decides whether that image looks like a chital alarm call. It has fewer than 1,000 adjustable values, called parameters. The large language models behind popular chatbots have billions.
4. **Pass it on.** The sensors relay short messages to each other by long-range, low-power radio called LoRa, until one reaches a unit with a mobile connection.
5. **Map.** A distant computer turns the alerts into a heat map. Recent calls glow brightly, and older ones fade.

Running a small model on the device itself is called TinyML, or edge AI. The advantage is practical. The sensor does not need to send hours of audio through a weak rural network. It sends only a short message: *I heard an alarm call here.*

## What it got right, and what it got wrong

In training, the model scored 0.91 on a measure called F1, where 1 is perfect. F1 rewards a system for finding real calls and punishes it for raising false ones.

In the real forest, the score fell to 0.72. A real forest is harder than a training set, and this is the number that matters most.

The team checked ten one-hour recordings by ear. They contained 23 separate bouts of alarm calling. At best, the system caught 20 of them. But at the setting with the best overall balance, it also raised about 2.5 false alarms an hour.

Here is what that could mean in practice. If that rate held through a 12-hour day, a village would receive about 30 false warnings daily. That is our own arithmetic, not a result from the study, and the paper does not say whether the rate is for one sensor or the whole network. Still, it shows the problem. People stop listening to an alarm that is usually wrong. The authors make the same point: cutting false alarms is essential to avoid what they call alarm fatigue.

There were other limits:

- **It hears deer, not tigers.** The authors say it is not yet known whether the calls are specific to tigers. A leopard may trigger them too.
- **Silence is not safety.** Animals fled without calling in more than a third of the staged approaches. The paper does not say how many of those involved the tiger costume. Even so, a quiet map could hide a real tiger.
- **Heat was a problem.** The relay unit shut down around midday on most days, probably because it overheated.
- **The monsoon was not tested.** The trial ran only in the dry season.
- **Nobody measured safety.** The paper does not claim that the system prevented an attack. It calls the work a proof of concept.

Thenghchu Tharu, who helped monitor the pilot, said its alerts matched the signs on the ground “exactly”. That experience is valuable. It is not the same as a controlled test, and the two should not be confused.

## Then the forest went quiet

After three months, the pilot ended. It was not expanded in Nepal, and the equipment went to India for further testing.

Co-author Casey Anderson, who led the deployment, told Mongabay that as the project’s resources ran low, the team could not establish the local staffing and university involvement needed to keep it running. Bhadai Tharu, a tiger attack survivor who chairs nearby Gauri Community Forest, said people had expected it to continue.

University support had been part of the plan. In July 2025, a [project page from the Great Plains Foundation](https://greatplainsfoundation.com/tiger-conservation-nepal-bioacoustics/) said the team was partnering with Tribhuvan University to train researchers and graduate students.

An information officer at Nepal’s Department of Forests and Soil Conservation, Sabnam Pathak, urged care, saying new tools should be deployed only after thorough study.

Both views can be true. The technology was not ready to be trusted with lives, and it stopped before anyone could find out whether it could be.

## Next door, the sirens are on

In March 2026, officials in Maharashtra, India, began using [a warning system near Pench Tiger Reserve](https://nagpurtoday.in/ai-alert-system-rolled-out-to-warn-villagers-of-tiger-leopard-movement-near-pench/03131742). News reports say that it combines two kinds of evidence: alarm calls from deer, monkeys and peacocks, and cameras that check for a tiger or leopard. The plan was to grow from three sites to 40.

On November 30, according to [a local report](https://www.thehitavada.com/Encyc/2026/12/3/tigers-turn-back-as-ai-triggered-alarms-alert-villagers-near-pench.html), a tiger approached Pipariya village twice and changed direction each time after an alarm sounded. That is encouraging, but it is one event described by the system’s operators. We found no independent evaluation yet.

Other tools are also in use:

- **AI cameras.** In India, a system called TrailGuard AI [sent tiger images to a phone in 30 to 42 seconds](https://pmc.ncbi.nlm.nih.gov/articles/PMC10580963/). Its authors said the trial was too small to show an effect on conflict.
- **Sirens in Nepal.** Early warning sirens have been installed in several locations, including [four places around Banke National Park](https://english.nepalnews.com/s/nation/ews-installed-to-reduce-human-wildlife-conflict-in-banke-national-park-surroundings/), covering elephants, tigers, leopards and nilgai.
- **Lion alerts in Botswana.** During a two-year pilot, villages received [1,017 alerts about nine tracked lions](https://www.frontiersin.org/journals/ecology-and-evolution/articles/10.3389/fevo.2018.00242/text). Livestock owners who acted on the alerts lost less. Those who did not act saw no such benefit.

The Botswana result carries the deepest lesson. An alert does not protect anyone. A person who trusts it, and acts on it, does.

## What a Nepali trial would need

Ten sensors at US$60 each cost about US$600. That figure leaves out the relay unit, network charges, repairs and, above all, people. The hardware is the cheap part.

A serious trial in Nepal could be built around five things:

1. **Community ownership.** User groups decide where sensors go, who receives alerts and what an alert asks people to do.
2. **Two kinds of evidence.** A sound alert triggers a check by camera, by tracks or by a trained local observer, before a wider warning goes out.
3. **A false alarm limit.** The community agrees in advance how many wrong alerts a week it will accept.
4. **A full year of testing.** That includes the monsoon, when rain, insects and humidity will challenge both the microphones and the model.
5. **A university partner.** Students and staff can check recordings, maintain equipment and publish the failures along with the successes. By Anderson’s account, this was one of the missing pieces last time.

Leopards deserve special attention. In Bardiya district, [eight of the 11 people killed by wildlife between mid-July 2025 and June 9, 2026](https://kathmandupost.com/province-no-5/2026/06/10/wildlife-attacks-kill-11-in-bardiya-in-under-a-year) were killed by leopards, and two by tigers. A system that hears *any* large predator may be more useful than one that hears only tigers.

Privacy also matters. A microphone in a community forest can record people as well as deer. Processing sound on the device and sending only short alerts helps, but the trial also stored about 11,000 hours of audio. Communities should decide what is kept, for how long and who can hear it.

## What research could ask next

These are open questions, not established results:

- Can a model tell a chital’s response to a tiger from its response to a leopard, a dog or a person?
- Does combining chital, langur and macaque calls reduce false alarms?
- How often do real tigers pass without any alarm call?
- Do alerts change where and when people collect fodder, and does that reduce attacks?

The tools for such work are becoming easier to reach. The study’s authors say their code is on GitHub, and open sound recognition projects such as [BirdNET](https://birdnet.cornell.edu/) already cover more than 11,000 species.

## The oldest network in the forest

It is tempting to tell this as a story about clever machines. The machine was the newest listener in the forest, and also the least experienced.

The chital were warning each other long before anyone built a sensor. People of the Tarai learned to read those calls over generations. Artificial intelligence has just begun its first lessons, and it still raises too many false alarms.

The best future for it may be a modest one: a patient extra pair of ears, checked by people who know what the forest sounds like when something is wrong.

{{< callout type="caution" title="If you use tiger forest" >}}
Follow the instructions of your park, Division Forest Office or user group. No app or sensor described here is a safety guarantee, and a quiet forest is not proof that it is safe. In Nepal’s attack records, being in a group was linked to a lower risk of death, and crouching or sitting to a higher one.
{{< /callout >}}

## Sources

**The Bardiya pilot**

- Kershenbaum and others (2026), [An autonomous network of acoustic detectors to map tiger risk by eavesdropping on prey alarm calls](https://ora.ox.ac.uk/objects/uuid:05039b04-7db3-4a55-b554-b4a1e1b4b07f), Remote Sensing in Ecology and Conservation
- University of Cambridge (February 2026), [Eavesdropping on wildlife to reduce human-tiger conflict](https://www.zoo.cam.ac.uk/news/eavesdropping-wildlife-reduce-human-tiger-conflict)
- Mongabay (October 2026), [In Nepal, AI builds on local knowledge to help prevent tiger attacks](https://news.mongabay.com/2026/10/in-nepal-ai-builds-on-local-knowledge-to-help-prevent-tiger-attacks/)
- Great Plains Foundation (July 2025), [Tiger conservation in Nepal: real-time acoustic monitoring for coexistence](https://greatplainsfoundation.com/tiger-conservation-nepal-bioacoustics/)

**Tigers, leopards and people in Nepal**

- Dhakal and others (2026), [Tigers in the neighborhood: factors associated with fatal tiger attacks in a human-dominated landscape, Nepal](https://pmc.ncbi.nlm.nih.gov/articles/PMC13478372/), Ecology and Evolution
- The Kathmandu Post (July 2026), [Habitat concerns grow as Nepal counts a record 429 tigers](https://kathmandupost.com/national/2026/07/30/habitat-concerns-grow-as-nepal-counts-a-record-429-tigers)
- The Kathmandu Post (June 2026), [Wildlife attacks kill 11 in Bardiya in under a year](https://kathmandupost.com/province-no-5/2026/06/10/wildlife-attacks-kill-11-in-bardiya-in-under-a-year)
- Nepal News (July 2026), [Early warning system installed around Banke National Park](https://english.nepalnews.com/s/nation/ews-installed-to-reduce-human-wildlife-conflict-in-banke-national-park-surroundings/)

**Warning systems elsewhere**

- Dertien and others (2023), [Mitigating human–wildlife conflict and monitoring endangered tigers using a real-time camera-based alert system](https://pmc.ncbi.nlm.nih.gov/articles/PMC10580963/), BioScience
- Weise and others (2019), [Lions at the gates](https://www.frontiersin.org/journals/ecology-and-evolution/articles/10.3389/fevo.2018.00242/text), Frontiers in Ecology and Evolution
- Nagpur Today (March 2026), [AI alert system rolled out near Pench](https://nagpurtoday.in/ai-alert-system-rolled-out-to-warn-villagers-of-tiger-leopard-movement-near-pench/03131742)
- The Hitavada (December 2026), [Tigers turn back as AI-triggered alarms alert villagers near Pench](https://www.thehitavada.com/Encyc/2026/12/3/tigers-turn-back-as-ai-triggered-alarms-alert-villagers-near-pench.html)

**Animal calls**

- Newton (1989), [Associations between langur monkeys and chital deer](https://www.ndm.ox.ac.uk/publication/20122), Ethology, abstract only
- Cornell Lab of Ornithology, [BirdNET](https://birdnet.cornell.edu/)
