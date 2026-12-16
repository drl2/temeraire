const { HandlebarsApplicationMixin } = foundry.applications.api;
const { ItemSheetV2 } = foundry.applications.sheets;

export default class BaseItemSheet extends HandlebarsApplicationMixin(ItemSheetV2) {
    static DEFAULT_OPTIONS = {
        tag: 'form',
        form: {
            submitOnChange: true,
            closeOnSubmit: false
        },
        window: {
            resizable: true
        },
        actions: {
            updateUses: this._onUpdateUses,
            changeResourceUses: this._onChangeResourceUses,
            updateResourceChecked: this._onUpdateResourceChecked,
            changeExpertiseLevel: this._onChangeExpertiseLevel
        }
    };

    static PARTS = {
        main: {
            template: "systems/temeraire/templates/items/baseitem.hbs"
        }
    };

    async _onRender(context, options) {
        await super._onRender(context, options);
        
        // Handle textarea resize to expand/sync window
        const textareas = this.element.querySelectorAll("textarea");
        if (textareas.length === 0) return;

        // Track initial textarea width when resize handle is grabbed
        textareas.forEach(textarea => {
            let startX = 0;
            let startWidth = 0;
            let isResizing = false;

            // Detect when user starts resizing
            const checkResize = (e) => {
                // Check if the user is dragging from the resize handle area
                const rect = textarea.getBoundingClientRect();
                const edgeThreshold = 10; // pixels from edge
                const isNearRight = e.clientX > rect.right - edgeThreshold;
                const isNearBottom = e.clientY > rect.bottom - edgeThreshold;
                
                if (isNearRight && isNearBottom) {
                    isResizing = true;
                    startX = e.clientX;
                    startWidth = textarea.offsetWidth;
                }
            };

            const onMouseMove = (e) => {
                if (!isResizing) return;
                
                const deltaX = e.clientX - startX;
                const newTextareaWidth = startWidth + deltaX;
                
                // Calculate what window width would be needed for this textarea width
                const rect = textarea.getBoundingClientRect();
                const textareaLeft = rect.left - this.element.getBoundingClientRect().left;
                const neededWidth = textareaLeft + newTextareaWidth + 20; // 20px for margin/padding
                
                // If textarea is trying to be wider than window allows, expand window
                if (neededWidth > this.position.width) {
                    this.setPosition({ width: neededWidth });
                }
            };

            const onMouseUp = () => {
                isResizing = false;
            };

            textarea.addEventListener("pointerdown", checkResize);
            document.addEventListener("pointermove", onMouseMove);
            document.addEventListener("pointerup", onMouseUp);

            // Store cleanup functions
            if (!this._textareaListeners) this._textareaListeners = [];
            this._textareaListeners.push({
                textarea,
                pointerdown: checkResize,
                pointermove: onMouseMove,
                pointerup: onMouseUp
            });
        });

        // Handle window resize to sync textarea responsiveness
        const onWindowResize = () => {
            textareas.forEach(textarea => {
                // If textarea has inline width set from manual resizing,
                // remove it so it becomes responsive to window width changes
                if (textarea.style.width) {
                    textarea.style.width = '';
                }
            });
        };

        // Debounce the resize handler slightly
        let resizeTimeout;
        const debouncedResize = () => {
            clearTimeout(resizeTimeout);
            resizeTimeout = setTimeout(onWindowResize, 100);
        };

        this.element.addEventListener("resize", debouncedResize);

        if (!this._textareaListeners) this._textareaListeners = [];
        this._textareaListeners.push({
            textarea: null,
            pointerdown: null,
            pointermove: null,
            pointerup: null,
            isWindowResize: true,
            element: this.element,
            handler: debouncedResize
        });
    }

    async close(options) {
        // Clean up event listeners
        if (this._textareaListeners) {
            this._textareaListeners.forEach(({ textarea, pointerdown, pointermove, pointerup, isWindowResize, element, handler }) => {
                if (isWindowResize) {
                    element.removeEventListener("resize", handler);
                } else {
                    textarea.removeEventListener("pointerdown", pointerdown);
                    document.removeEventListener("pointermove", pointermove);
                    document.removeEventListener("pointerup", pointerup);
                }
            });
        }
        return super.close(options);
    }

    async _prepareContext(options) {
        const context = await super._prepareContext(options);
        context.multilineName = ["equipment"].includes(this.document.type);
        context.system = this.document.system;
        const fieldLabels = {
            description: "Description",
            level: "Level",
            rating: "Rating",
            uses: "Uses",
            checked: "Checked"
        };

        context.itemFields = Object.entries(this.document.system.toObject())
            .filter(([name]) => !(this.document.type === "resource" && name === "description"))
            .map(([name, value]) => {
            const isResourceUses = this.document.type === "resource" && name === "uses";
            const isResourceChecked = this.document.type === "resource" && name === "checked";
            const uses = Math.max(0, Math.min(5, Number(value) || 0));
            const checked = Math.min(Math.max(0, Number(value) || 0), uses);
            const isExpertiseLevel = this.document.type === "areaofexpertise" && name === "level";
            const level = Math.max(1, Math.min(3, Number(value) || 1));

            return {
                name,
                value,
                label: `Temeraire.${fieldLabels[name] ?? name}`,
                isBoolean: typeof value === "boolean",
                isTextarea: name === "description",
                isResourceUses,
                isResourceChecked,
                canDecreaseUses: isResourceUses && uses > 0,
                canIncreaseUses: isResourceUses && uses < 5,
                isExpertiseLevel,
                canDecreaseLevel: isExpertiseLevel && level > 1,
                canIncreaseLevel: isExpertiseLevel && level < 3,
                boxes: isResourceChecked ? Array.from({ length: this.document.system.uses }, (_, index) => ({
                    checked: index < checked,
                    number: index + 1
                })) : [],
                inputType: typeof value === "number" ? "number" : "text"
            };
        });

        return context;
    }

    static async _onUpdateUses(event, target) {
        if (this.document.type !== "resource") return;

        const boxGroup = target.closest(".tem-base-item-sheet__uses-boxes");
        if (!boxGroup) return;

        const uses = boxGroup.querySelectorAll("input[type='checkbox']:checked").length;
        await this.document.update({ "system.uses": uses });
    }

    static async _onChangeResourceUses(event, target) {
        if (this.document.type !== "resource") return;

        const delta = Number(target.dataset.delta);
        if (![-1, 1].includes(delta)) return;

        const uses = Math.max(0, Math.min(5, this.document.system.uses + delta));
        const checked = Math.min(this.document.system.checked, uses);
        if (uses === this.document.system.uses && checked === this.document.system.checked) return;

        await this.document.update({
            "system.uses": uses,
            "system.checked": checked
        });
    }

    static async _onUpdateResourceChecked(event, target) {
        if (this.document.type !== "resource") return;

        const boxGroup = target.closest(".tem-base-item-sheet__uses-boxes");
        if (!boxGroup) return;

        const checked = boxGroup.querySelectorAll("input[type='checkbox']:checked").length;
        await this.document.update({ "system.checked": checked });
    }

    static async _onChangeExpertiseLevel(event, target) {
        if (this.document.type !== "areaofexpertise") return;

        const level = Math.max(1, Math.min(3, Number(target.value) || 1));
        if (level === this.document.system.level) return;

        await this.document.update({ "system.level": level });
    }
}
