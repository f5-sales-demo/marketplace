---
name: ansible
description: Look up modules and validate, check, or run trusted Ansible projects on an Ubuntu controller.
---

Use `ansible_status` to verify the controller and `ansible_doc` to look up
module options. Use the operator's selected playbook and inventory. Set
`project` when the project configuration lives outside the playbook's
directory. Execution tools report the recap and affected targets.

Use `ansible_guide` for the F5 Distributed Cloud examples and generator. For
the XC example, keep the API token in the controller environment and use
the generated playbooks for preview, apply, verification, and teardown.
