---
id: 25afa97a-1924-498f-91b0-90d6a2e0d527
date: 2027-01-02
category: Fixed
---
On a Mac, undoing an agent's changes leaves a file that you saved in your own editor while the agent's command was running, and names it. Before, such a save could be counted as the agent's. What a command wrote through a container stays too. macOS does not tell every editor from Atlas, so look at the files before you undo.
