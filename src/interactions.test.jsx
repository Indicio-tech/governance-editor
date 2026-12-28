import React from "react"
import {
  render,
  screen,
  cleanup,
  fireEvent,
  act,
  waitFor,
  within,
} from "@testing-library/react"
import { Provider } from "react-redux"
import Axios from "axios"

import AppContainer from "./UI/AppContainer"
import store from "./store"
import { clearGovernanceState } from "./redux/governanceReducer"
import {
  clearNotificationsState,
  setNotificationState,
} from "./redux/notificationsReducer"

import format1 from "./__fixtures__/format1.json"
import format2 from "./__fixtures__/format2.json"

// Keeps the tests off the network
vi.mock("axios", () => ({ __esModule: true, default: vi.fn() }))

const clone = (o) => JSON.parse(JSON.stringify(o))
const state = () => store.getState().governance

beforeEach(() => {
  store.dispatch(clearGovernanceState())
  store.dispatch(clearNotificationsState())
  vi.spyOn(console, "log").mockImplementation(() => {})
  vi.spyOn(console, "error").mockImplementation(() => {})
  Axios.mockReset()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

function renderAt(path = "/governance") {
  window.history.pushState({}, "", path)
  return render(
    <Provider store={store}>
      <AppContainer />
    </Provider>
  )
}

const goTo = (path) => {
  cleanup()
  return renderAt(path)
}

// Loads a governance file through the "Get governance via API" form
async function loadViaApi(file) {
  Axios.mockResolvedValue({ data: clone(file) })
  fireEvent.change(screen.getByPlaceholderText(/mrg\.com/), {
    target: { value: "https://example.com/governance.json" },
  })
  await act(async () => {
    fireEvent.click(screen.getAllByRole("button", { name: "Upload" })[1])
  })
}

async function load(file) {
  renderAt()
  await loadViaApi(file)
  await waitFor(() => expect(state().participants.length).toBeGreaterThan(0))
}

const modal = (title) => within(screen.getByText(title).closest(".modal"))

const fill = (container, name, value) =>
  fireEvent.change(container.querySelector(`[name="${name}"]`), {
    target: { value },
  })

async function fillModal(title, values, submit) {
  const root = screen.getByText(title).closest(".modal")
  Object.entries(values).forEach(([k, v]) => fill(root, k, v))
  await act(async () => {
    fireEvent.click(within(root).getByRole("button", { name: submit }))
  })
}

// react-select: open the n-th dropdown on the page and pick an option
function pick(index, label) {
  const input = document.querySelectorAll('input[id^="react-select"]')[index]
  fireEvent.focus(input)
  fireEvent.keyDown(input, { key: "ArrowDown", keyCode: 40 })
  const option = Array.from(
    document.querySelectorAll('[id*="-option-"]')
  ).find((el) => el.textContent === label)
  fireEvent.click(option)
}

const notice = (text) => expect(screen.getByText(text)).toBeInTheDocument()

describe("loading a governance file", () => {
  test("rejects a URL that is not http(s)", async () => {
    renderAt()
    fireEvent.change(screen.getByPlaceholderText(/mrg\.com/), {
      target: { value: "ftp://example.com/g.json" },
    })
    fireEvent.click(screen.getAllByRole("button", { name: "Upload" })[1])
    notice(/URL address is not correct/)
    expect(Axios).not.toHaveBeenCalled()
  })

  test("logs a failed API request and loads nothing", async () => {
    renderAt()
    Axios.mockRejectedValue(new Error("offline"))
    fireEvent.change(screen.getByPlaceholderText(/mrg\.com/), {
      target: { value: "http://example.com/g.json" },
    })
    await act(async () => {
      fireEvent.click(screen.getAllByRole("button", { name: "Upload" })[1])
    })
    expect(console.error).toHaveBeenCalled()
    expect(state().participants).toHaveLength(0)
  })

  test("rejects an unsupported format", async () => {
    renderAt()
    await loadViaApi({ format: "9.0", name: "x" })
    notice(/governance format is not supported/)
  })

  test("reads a selected file and uploads it", async () => {
    renderAt()
    const file = new File([JSON.stringify(format2)], "gov.json", {
      type: "application/json",
    })
    const parse = vi.spyOn(JSON, "parse")
    fireEvent.change(document.querySelector('input[type="file"]'), {
      target: { files: [file] },
    })
    notice(/gov\.json, has been selected/)
    await waitFor(() => expect(parse).toHaveBeenCalled())
    await act(async () => {
      fireEvent.click(screen.getAllByRole("button", { name: "Upload" })[0])
    })
    await waitFor(() => expect(state().metadata.name).toBe(format2.name))
  })
})

describe("landing page actions", () => {
  test("Edit and Download require a governance file", async () => {
    renderAt()
    fireEvent.click(screen.getByRole("button", { name: "Edit" }))
    notice("Can't edit metadata before selecting governance file")
    await act(async () => {
      fireEvent.click(screen.getByText("Download"))
    })
    notice(/Governance file is not selected/)
  })

  test("creates new governance metadata", async () => {
    renderAt()
    fireEvent.click(screen.getByRole("button", { name: "Create" }))
    await fillModal(
      "Add Governance Metadata",
      {
        author: "did:example:new",
        name: "New Framework",
        description: "d",
        version: "1",
        format: "2.0",
        docs_uri: "https://example.com",
      },
      "Add"
    )
    expect(state().metadata.name).toBe("New Framework")
    expect(state().selectedGovernance.id).toBeTruthy()
  })

  test("cancel closes the create dialog", () => {
    renderAt()
    fireEvent.click(screen.getByRole("button", { name: "Create" }))
    fireEvent.click(
      modal("Add Governance Metadata").getByRole("button", { name: "Cancel" })
    )
    expect(
      screen.queryByText("Add Governance Metadata")
    ).not.toBeInTheDocument()
  })

  test("edits metadata, and reports when nothing changed", async () => {
    await load(format2)
    fireEvent.click(screen.getByRole("button", { name: "Edit" }))
    await fillModal("Update Governance Metadata", {}, /Update|Save|Add|Edit/)
    notice("No changes have been made")
    fireEvent.click(screen.getByRole("button", { name: "Edit" }))
    await fillModal(
      "Update Governance Metadata",
      { name: "Renamed" },
      /Update|Save|Add|Edit/
    )
    notice("Governance Metadata has been changed")
    expect(state().metadata.name).toBe("Renamed")
  })

  test.each([
    ["1.0", format1],
    ["2.0", format2],
  ])("downloads a %s file with its contents", async (_v, fixture) => {
    await load(fixture)
    let blob
    URL.createObjectURL = vi.fn((b) => {
      blob = b
      return "blob:x"
    })
    URL.revokeObjectURL = vi.fn()
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {})
    await act(async () => {
      fireEvent.click(screen.getByText("Download"))
    })
    notice("Selected governance file is downloaded")
    const text = await new Promise((resolve) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result)
      reader.readAsText(blob)
    })
    const out = JSON.parse(text)
    expect(out.name).toBe(fixture.name)
    expect(out.schemas.map((s) => s.id)).toEqual(
      fixture.schemas.map((s) => s.id)
    )
    expect(Object.keys(out.roles)).toEqual(Object.keys(fixture.roles))
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:x")
  })
})

describe.each([
  ["1.0", format1],
  ["2.0", format2],
])("format %s editing", (version, fixture) => {
  test("adding a schema validates input", async () => {
    goTo("/governance/schemas")
    const add = () =>
      fireEvent.click(screen.getByRole("button", { name: /^(Add|Save)$/ }))
    add()
    notice(/before (providing|adding) Schema ID or Schema Name/)
    fill(document.body, "id", "bad")
    fill(document.body, "name", "n")
    add()
    notice(/4 parts structure/)
    fill(document.body, "id", "abc:2:Name:1.0")
    add()
    notice("Can't create schema before selecting governance file")
  })

  test("adds a schema with issuer and verifier roles, then opens it", async () => {
    await load(fixture)
    goTo("/governance/schemas")
    const roles = state().roles.length
    fill(document.body, "id", "abc:2:Badge:1.0")
    fill(document.body, "name", "Badge Credential")
    fireEvent.click(screen.getByRole("button", { name: /^(Add|Save)$/ }))
    notice("The new schema has been added")
    expect(state().schemas).toHaveLength(fixture.schemas.length + 1)
    expect(state().roles).toHaveLength(roles + 2)
    fireEvent.click(screen.getByText("Badge Credential"))
    expect(window.location.pathname).toBe("/governance/schemas/3")
  })

  test("edits a schema and assigns a participant role", async () => {
    await load(fixture)
    goTo("/governance/schemas/1")
    fireEvent.click(screen.getByRole("button", { name: "Edit" }))
    await fillModal(
      "Update Governance Participant",
      { name: "Email v2" },
      "Update"
    )
    expect(state().schemas[0].name).toBe("Email v2")

    pick(0, "Proven verifier agency")
    pick(1, "Issuer")
    fireEvent.click(screen.getByRole("button", { name: "Add" }))
    expect(state().participants[1].roles).toContain("role_2")

    fireEvent.click(screen.getAllByText("Proven issuer agency")[0])
    expect(window.location.pathname).toBe("/governance/participants/1")
  })

  // Unknown schema ids are not covered: the schema page currently throws
  test("an unknown participant id redirects to the list", async () => {
    await load(fixture)
    goTo("/governance/participants/99")
    expect(window.location.pathname).toBe("/governance/participants")
  })

  test("adds a participant and opens it", async () => {
    await load(fixture)
    goTo("/governance/participants")
    const add = () =>
      fireEvent.click(screen.getByRole("button", { name: /^(Add|Save)$/ }))
    // Only the format 1.0 page validates that a name was entered
    if (version === "1.0") {
      add()
      notice("Can't create participant, please add participant name")
    }
    fill(document.body, "name", "Third agency")
    add()
    expect(state().participants).toHaveLength(3)
    fireEvent.click(screen.getByText("Third agency"))
    expect(window.location.pathname).toBe("/governance/participants/3")
  })

  test("refuses participants without a governance file", () => {
    renderAt("/governance/participants")
    // Format 2.0 routes are the default when nothing is loaded
    fill(document.body, "name", "Nobody")
    fireEvent.click(screen.getByRole("button", { name: /^(Add|Save)$/ }))
    notice("Can't create participant before selecting governance file")
    fireEvent.click(screen.getByRole("button", { name: "Edit" }))
    notice(
      "Can't edit participants metadata before selecting governance file"
    )
  })

  test("edits participants metadata", async () => {
    await load(fixture)
    goTo("/governance/participants")
    // The "no changes" path is not covered: a string version from a loaded
    // file never equals the Number() the form compares it with
    fireEvent.click(screen.getByRole("button", { name: "Edit" }))
    await fillModal(
      "Update Participants Metadata",
      { topic: "uri:new-topic" },
      "Update"
    )
    notice("Participants Metadata has been updated")
    expect(state().participantsMetadata.topic).toBe("uri:new-topic")
  })

  test("edits a participant and assigns a schema role", async () => {
    await load(fixture)
    goTo("/governance/participants/1")
    fireEvent.click(screen.getByRole("button", { name: "Edit" }))
    const values = { name: "Updated agency", did: "did:example:1" }
    if (version === "2.0") values.city = "Provo"
    await fillModal("Update Governance Participant", values, "Update")
    expect(state().participants[0]).toMatchObject(values)

    pick(0, "Verify")
    pick(1, "Email Credential")
    fireEvent.click(screen.getByRole("button", { name: "Add" }))
    expect(state().participants[0].roles.length).toBeGreaterThan(2)
  })
})

describe("notifications", () => {
  test("can be closed and expire on their own", () => {
    vi.useFakeTimers()
    renderAt()
    act(() => {
      store.dispatch(
        setNotificationState({ message: "first", type: "warning" })
      )
    })
    fireEvent.click(screen.getByText("\u00d7"))
    expect(screen.queryByText("first")).not.toBeInTheDocument()

    act(() => {
      store.dispatch(setNotificationState({ message: "second", type: "other" }))
    })
    notice("second")
    act(() => {
      vi.advanceTimersByTime(6000)
    })
    expect(screen.queryByText("second")).not.toBeInTheDocument()
  })
})
