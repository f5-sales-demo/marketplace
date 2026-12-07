# Ansible

Look up modules and run trusted Ansible playbooks on an Ubuntu controller.
The [F5 Distributed Cloud quickstart](https://f5-sales-demo.github.io/ansible/en/quickstart/)
shows how to generate a runnable project from the
[public Ansible examples](https://github.com/f5-sales-demo/ansible).

## Install

Use xcsh 25.2.3 or later. On Ubuntu, activate a Python 3.12 virtual
environment before starting xcsh. Install Ansible Core and Runner together.

```sh
python3.12 -m venv .venv
. .venv/bin/activate
python -m pip install ansible-core==2.21.7 ansible-runner==2.4.3
xcsh plugin marketplace add f5-sales-demo/marketplace
xcsh plugin install ansible@f5-sales-demo-marketplace
```

| Command | Purpose |
| --- | --- |
| `/ansible guide` | Open the documentation links. |
| `/ansible status` | Verify controller discovery and report Python, Core, and Runner versions. |
| `/ansible doc {"module":"ansible.builtin.uri"}` | Show options for a module. |
| `/ansible validate {"playbook":"apply.yml","inventory":"inventory.yml"}` | Check playbook syntax. |
| `/ansible check {"playbook":"apply.yml","inventory":"inventory.yml"}` | Run Ansible check mode. |
| `/ansible run {"playbook":"apply.yml","inventory":"inventory.yml"}` | Execute the playbook. |
| `/ansible cancel` | Cancel the active Ansible action, including one started by the agent. |

Agent tools use the same arguments and behavior, with names such as
`ansible_validate`, `ansible_check`, and `ansible_run`.

Paths are relative to the xcsh session directory. Execution uses the
playbook directory as its working directory. If your `ansible.cfg` is
elsewhere, set the optional `project` to its directory. The optional
`timeoutSeconds` defaults to 1800. Results include the selected project,
playbook, inventory, and any failed task and host names. For detailed task
output, run the equivalent CLI command in a private terminal.

Inventory loading, syntax validation, and check mode can execute code in a
trusted Ansible project. Task behavior determines what changes check mode can
make. Cancellation and timeouts can leave completed task changes in place.
The guide opens on macOS. Ansible execution is qualified on Ubuntu.
