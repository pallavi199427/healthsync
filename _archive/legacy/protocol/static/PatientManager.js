// PatientManager.js - Handles patient selection and data loading from external API

class PatientManager {
    constructor(app) {
        this.app = app;
        this.currentPatientId = null;
        this.currentPatientData = null;
    }

    async loadExternalPatients() {
        try {
            this.app.showMessage('Loading patient list...', 'info');

            const response = await fetch('/api/external/patients');
            const data = await response.json();

            if (!data.success) {
                throw new Error(data.error || 'Failed to load patients');
            }

            const select = document.getElementById('externalPatientsSelect');
            select.innerHTML = '<option value="">Select patient from your list...</option>';

            data.patients.forEach(patient => {
                const option = document.createElement('option');
                option.value = patient.patient_id;
                option.textContent = `${patient.name}${patient.has_protocol ? ' - Has Protocol' : ''}`;
                option.dataset.patientName = patient.name;
                option.dataset.hasProtocol = patient.has_protocol;
                select.appendChild(option);
            });

            this.app.showMessage(`Loaded ${data.patients.length} patients`, 'success');

            // Check if userId is in URL parameters and auto-load that patient
            const urlParams = new URLSearchParams(window.location.search);
            const userIdFromUrl = urlParams.get('userId');

            if (userIdFromUrl) {
                console.log(`Auto-loading patient from URL: ${userIdFromUrl}`);

                // Set the dropdown value
                select.value = userIdFromUrl;

                // Hide the patient selection section since it was auto-selected
                const userSection = document.querySelector('.user-section');
                if (userSection) {
                    userSection.style.display = 'none';
                }

                // Auto-load the patient
                await this.loadSelectedPatient();
            }

        } catch (error) {
            console.error('Error loading external patients:', error);
            this.app.showMessage(`Error loading patients: ${error.message}`, 'error');
        }
    }

    async loadSelectedPatient() {
        const select = document.getElementById('externalPatientsSelect');
        const patientId = select.value;

        if (!patientId) {
            this.app.showMessage('Please select a patient', 'error');
            return;
        }

        const selectedOption = select.options[select.selectedIndex];
        const patientName = selectedOption.dataset.patientName;
        const hasProtocol = selectedOption.dataset.hasProtocol === 'true';

        try {
            // Clear all previous patient data before loading new patient
            this.app.clearAllData();

            this.app.showMessage(`Loading data for ${patientName}...`, 'info');

            this.currentPatientId = patientId;

            // Check if protocol exists
            console.log(`Checking for existing protocol for patient: ${patientId}`);
            const protocolCheck = await fetch(`/api/external/patient/${patientId}/protocol/check`);
            const protocolData = await protocolCheck.json();

            console.log('Protocol check response:', protocolData);

            if (protocolData.success && protocolData.exists && protocolData.protocol) {
                // Protocol exists and was retrieved - load for viewing
                console.log(`Existing protocol found for ${patientName}`);
                await this.loadExistingProtocol(patientId, patientName, protocolData);
            } else {
                // No protocol - load reports for new protocol creation
                console.log(`No existing protocol for ${patientName}, loading reports for new protocol`);
                await this.loadReportsForNewProtocol(patientId, patientName);
            }

        } catch (error) {
            console.error('Error loading patient:', error);
            this.app.showMessage(`Error loading patient: ${error.message}`, 'error');
        }
    }

    async loadExistingProtocol(patientId, patientName, protocolData) {
        try {
            this.app.showMessage(`Loading existing protocol for ${patientName}...`, 'info');

            // Set current patient
            this.app.setCurrentPatient({
                patient_id: patientId,
                name: patientName,
                has_protocol: true
            });

            // Load the existing protocol data
            const protocol = protocolData.protocol;
            const weeklyTargets = protocolData.weekly_targets;

            // Store protocol for viewing
            this.app.setCompleteProtocol(protocol);
            if (weeklyTargets) {
                this.app.setWeeklyProgression(weeklyTargets);
            }

            // Mark wizard steps as accessible
            this.app.wizardManager.markStepComplete(1); // Patient selected
            this.app.wizardManager.markStepComplete(2); // Can go to baseline
            this.app.wizardManager.markStepComplete(3); // Can review
            this.app.wizardManager.markStepComplete(4); // Can configure

            // Display protocol results
            this.app.protocolGenerator.displayProtocolResults(protocol, weeklyTargets);

            // Navigate to Step 5 to show existing protocol
            this.app.wizardGoToStep(5);

            // Show "Enter New Baseline" button and hide "Back to Config" button for existing protocols
            const backButton = document.getElementById('step5-back');
            const newBaselineButton = document.getElementById('step5-new-baseline');
            if (backButton) backButton.style.display = 'none';
            if (newBaselineButton) newBaselineButton.style.display = 'inline-block';

            this.app.showMessage(`Existing protocol loaded. Review below or click "Enter New Baseline Data" to update.`, 'success');

        } catch (error) {
            console.error('Error loading existing protocol:', error);
            this.app.showMessage(`Error loading protocol: ${error.message}`, 'error');
        }
    }

    async loadReportsForNewProtocol(patientId, patientName) {
        try {
            this.app.showMessage(`Loading medical reports for ${patientName}...`, 'info');

            // Fetch medical reports
            const response = await fetch(`/api/external/patient/${patientId}/reports`);
            const data = await response.json();

            if (!data.success) {
                throw new Error(data.error || 'Failed to load patient reports');
            }

            // Set current patient
            this.app.setCurrentPatient({
                patient_id: patientId,
                name: patientName,
                has_protocol: false
            });

            // Store baseline data
            this.app.setEnhancedBaseline(data.enhanced_baseline);

            // Populate baseline form from reports
            this.populateBaselineFromReports(data.form_data);

            // Fetch and populate lifestyle information
            await this.fetchAndPopulateLifestyleInfo(patientId);

            // Fetch and populate body metrics
            await this.fetchAndPopulateBodyMetrics(patientId);

            // Navigate to Step 2 (Baseline Input)
            this.app.wizardManager.markStepComplete(1); // Patient selected
            this.app.wizardGoToStep(2);

            this.app.showMessage(`Loaded medical reports for ${patientName}. Please review and update baseline data.`, 'success');

        } catch (error) {
            console.error('Error loading reports:', error);
            this.app.showMessage(`Error loading reports: ${error.message}`, 'error');
        }
    }

    setTimePickerValue(picker, timeValue) {
        // timeValue is in 24-hour format like "06:00" or "18:00"
        const [hours24Str, minutesStr] = timeValue.split(':');
        const hour24 = parseInt(hours24Str);
        const minutes = parseInt(minutesStr);

        // Convert to 12-hour format
        let hour12 = hour24 % 12;
        if (hour12 === 0) hour12 = 12;
        const period = hour24 >= 12 ? 'PM' : 'AM';

        // Round minutes to nearest 5-minute interval
        const roundedMinutes = Math.round(minutes / 5) * 5;

        // Set the dropdown values
        picker.hourSelect.value = hour12.toString();
        picker.minuteSelect.value = roundedMinutes.toString();
        picker.periodSelect.value = period;

        console.log(`  → Set picker: ${hour12}:${roundedMinutes.toString().padStart(2, '0')} ${period}`);
    }

    async fetchAndPopulateLifestyleInfo(patientId) {
        try {
            // Fetch lifestyle information via proxy endpoint
            const response = await fetch(`/api/external/patient/${patientId}/lifestyle-info`);

            if (response.ok) {
                const lifestyleData = await response.json();
                console.log('Loaded lifestyle information:', lifestyleData);

                // Add small delay to ensure DOM is fully ready
                await new Promise(resolve => setTimeout(resolve, 200));

                // Populate lifestyle fields in the form
                // Use TimePicker API for time fields since they have custom dropdowns
                if (lifestyleData.wake_time) {
                    const wakeTimeInput = document.getElementById('wakeTime');
                    if (wakeTimeInput) {
                        // Set the hidden input value first
                        wakeTimeInput.value = lifestyleData.wake_time;

                        // Then update the custom picker if it exists
                        if (window.timePicker) {
                            const picker = window.timePicker.pickers.get(wakeTimeInput);
                            if (picker) {
                                this.setTimePickerValue(picker, lifestyleData.wake_time);
                            }
                        }
                        console.log('✓ Set wake_time:', lifestyleData.wake_time);
                    } else {
                        console.warn('✗ wakeTime input not found');
                    }
                }

                if (lifestyleData.sleep_time) {
                    const sleepTimeInput = document.getElementById('sleepTime');
                    if (sleepTimeInput) {
                        // Set the hidden input value first
                        sleepTimeInput.value = lifestyleData.sleep_time;

                        // Then update the custom picker if it exists
                        if (window.timePicker) {
                            const picker = window.timePicker.pickers.get(sleepTimeInput);
                            if (picker) {
                                this.setTimePickerValue(picker, lifestyleData.sleep_time);
                            }
                        }
                        console.log('✓ Set sleep_time:', lifestyleData.sleep_time);
                    } else {
                        console.warn('✗ sleepTime input not found');
                    }
                }

                if (lifestyleData.work_start_time) {
                    const workStartInput = document.getElementById('workStart');
                    if (workStartInput) {
                        // Set the hidden input value first
                        workStartInput.value = lifestyleData.work_start_time;

                        // Then update the custom picker if it exists
                        if (window.timePicker) {
                            const picker = window.timePicker.pickers.get(workStartInput);
                            if (picker) {
                                this.setTimePickerValue(picker, lifestyleData.work_start_time);
                            }
                        }
                        console.log('✓ Set work_start_time:', lifestyleData.work_start_time);
                    } else {
                        console.warn('✗ workStart input not found');
                    }
                }

                if (lifestyleData.work_end_time) {
                    const workEndInput = document.getElementById('workEnd');
                    if (workEndInput) {
                        // Set the hidden input value first
                        workEndInput.value = lifestyleData.work_end_time;

                        // Then update the custom picker if it exists
                        if (window.timePicker) {
                            const picker = window.timePicker.pickers.get(workEndInput);
                            if (picker) {
                                this.setTimePickerValue(picker, lifestyleData.work_end_time);
                            }
                        }
                        console.log('✓ Set work_end_time:', lifestyleData.work_end_time);
                    } else {
                        console.warn('✗ workEnd input not found');
                    }
                }

                if (lifestyleData.diet_preferences && lifestyleData.diet_preferences.length > 0) {
                    // Uncheck all diet checkboxes first (handle both name variations)
                    document.querySelectorAll('input[name="dietPreferences"], input[name="dietPreference"]').forEach(cb => cb.checked = false);

                    // Check the ones from saved data
                    lifestyleData.diet_preferences.forEach(pref => {
                        // Try to find checkbox by value (handle both singular and plural names)
                        let checkbox = document.querySelector(`input[name="dietPreferences"][value="${pref}"]`);
                        if (!checkbox) {
                            checkbox = document.querySelector(`input[name="dietPreference"][value="${pref}"]`);
                        }
                        if (checkbox) {
                            checkbox.checked = true;
                            console.log('✓ Checked diet preference:', pref);
                        } else {
                            console.warn('✗ Checkbox not found for diet preference:', pref);
                        }
                    });
                }

                if (lifestyleData.allergies_intolerances) {
                    const allergiesInput = document.getElementById('allergiesIntolerances');
                    if (allergiesInput) {
                        allergiesInput.value = lifestyleData.allergies_intolerances;
                        console.log('✓ Set allergies:', lifestyleData.allergies_intolerances);
                    } else {
                        console.warn('✗ allergiesIntolerances input not found');
                    }
                }

                if (lifestyleData.activity_level) {
                    const activitySelect = document.getElementById('activityLevel');
                    if (activitySelect) {
                        activitySelect.value = lifestyleData.activity_level;
                        console.log('✓ Set activity_level:', lifestyleData.activity_level);
                    } else {
                        console.warn('✗ activityLevel select not found');
                    }
                }

                console.log('✓ Lifestyle information pre-filled from saved data');
            } else if (response.status === 404) {
                console.log('No saved lifestyle information found for this patient');
            }
        } catch (error) {
            console.warn('Could not load lifestyle information:', error);
            // Don't show error to user as this is optional data
        }
    }

    async fetchAndPopulateBodyMetrics(patientId) {
        try {
            // Fetch body metrics via proxy endpoint
            const response = await fetch(`/api/external/patient/${patientId}/body-metrics/latest`);

            if (response.ok) {
                const bodyMetrics = await response.json();
                console.log('Loaded body metrics:', bodyMetrics);

                // Add small delay to ensure DOM is fully ready
                await new Promise(resolve => setTimeout(resolve, 200));

                // Populate body metrics fields - these override report data with actual saved metrics
                if (bodyMetrics.weight) {
                    const weightInput = document.getElementById('weight');
                    if (weightInput) {
                        weightInput.value = bodyMetrics.weight;
                        console.log('✓ Set weight:', bodyMetrics.weight);
                    }
                }

                if (bodyMetrics.height) {
                    const heightInput = document.getElementById('height');
                    if (heightInput) {
                        heightInput.value = bodyMetrics.height;
                        console.log('✓ Set height:', bodyMetrics.height);
                    }
                }

                if (bodyMetrics.waist_circumference) {
                    const waistInput = document.getElementById('waistCircumference');
                    if (waistInput) {
                        waistInput.value = bodyMetrics.waist_circumference;
                        console.log('✓ Set waist_circumference:', bodyMetrics.waist_circumference);
                    }
                }

                if (bodyMetrics.neck_circumference) {
                    const neckInput = document.getElementById('neckCircumference');
                    if (neckInput) {
                        neckInput.value = bodyMetrics.neck_circumference;
                        console.log('✓ Set neck_circumference:', bodyMetrics.neck_circumference);
                    }
                }

                if (bodyMetrics.hip_circumference) {
                    const hipInput = document.getElementById('hipCircumference');
                    if (hipInput) {
                        hipInput.value = bodyMetrics.hip_circumference;
                        console.log('✓ Set hip_circumference:', bodyMetrics.hip_circumference);
                    }
                }

                if (bodyMetrics.body_fat_percentage) {
                    const bodyFatInput = document.getElementById('bodyfat');
                    if (bodyFatInput) {
                        bodyFatInput.value = bodyMetrics.body_fat_percentage;
                        console.log('✓ Set body_fat_percentage:', bodyMetrics.body_fat_percentage);
                    }
                }

                if (bodyMetrics.bmi) {
                    const bmiInput = document.getElementById('bmi');
                    if (bmiInput) {
                        bmiInput.value = bodyMetrics.bmi.toFixed(1);
                        console.log('✓ Set BMI:', bodyMetrics.bmi);
                    }
                }

                console.log('✓ Body metrics pre-filled from saved data');
            } else if (response.status === 404) {
                console.log('No saved body metrics found for this patient - using report data');
            }
        } catch (error) {
            console.warn('Could not load body metrics:', error);
            // Don't show error to user as this is optional data
        }
    }

    populateBaselineFromReports(formData) {
        if (!formData) return;

        // Clear medications and supplements first to avoid mixing old data
        if (window.medicationManager) {
            window.medicationManager.setMedications([]);
        }
        if (window.supplementManager) {
            window.supplementManager.setSupplements([]);
        }

        // Populate demographics
        if (formData.demographics) {
            this.setFormValue('age', formData.demographics.age);
            this.setFormValue('gender', formData.demographics.gender);
            this.setFormValue('height', formData.demographics.height_cm);
            this.setFormValue('weight', formData.demographics.weight_kg);

            // Trigger gender change to show/hide hip circumference field
            if (window.bodyFatCalculator) {
                window.bodyFatCalculator.handleGenderChange();
            }
        }

        // Populate metabolic data
        if (formData.metabolic) {
            this.setFormValue('hba1c', formData.metabolic.hba1c_pct);
            this.setFormValue('fbg', formData.metabolic.fbg_mgdl);
            this.setFormValue('triglycerides', formData.metabolic.tg_mg_dl);
            this.setFormValue('hdl', formData.metabolic.hdl_mg_dl);
            this.setFormValue('ldl', formData.metabolic.ldl_mg_dl);
            this.setFormValue('egfr', formData.metabolic.egfr);
            this.setFormValue('creatinine', formData.metabolic.creatinine_mg_dl);

            // Populate body fat using body fat calculator
            if (window.bodyFatCalculator) {
                window.bodyFatCalculator.populateFromData(formData.metabolic, formData.body_measurements || {});
            } else {
                this.setFormValue('bodyfat', formData.metabolic.bodyfat_pct);
            }
        }

        // Populate body measurements
        if (formData.body_measurements) {
            this.setFormValue('waistCircumference', formData.body_measurements.waist_cm);
            this.setFormValue('neckCircumference', formData.body_measurements.neck_cm);
            this.setFormValue('hipCircumference', formData.body_measurements.hip_cm);
        }

        // Populate laboratory results
        if (formData.lab_results) {
            this.setFormValue('vitaminB12', formData.lab_results.vitamin_b12);
            this.setFormValue('vitaminD', formData.lab_results.vitamin_d);
        }

        // Populate lifestyle
        if (formData.lifestyle) {
            this.setFormValue('wakeTime', formData.lifestyle.wake_time);
            this.setFormValue('sleepTime', formData.lifestyle.sleep_time);
            this.setFormValue('workStart', formData.lifestyle.work_start);
            this.setFormValue('workEnd', formData.lifestyle.work_end);
            this.setFormValue('culturalPreference', formData.lifestyle.cultural_food_preference);
            this.setFormValue('activityLevel', formData.lifestyle.activity_level);
        }

        // Populate medications using medication manager
        console.log('PatientManager: Populating medications...', formData.medications);
        if (formData.medications && formData.medications.length > 0) {
            if (window.medicationManager) {
                console.log('PatientManager: Using medicationManager to populate', formData.medications);
                window.medicationManager.populateFromData(formData.medications);
            } else {
                console.log('PatientManager: medicationManager not found, using app.setMedications');
                this.app.setMedications(formData.medications);
            }
        } else {
            console.log('PatientManager: No medications in patient data');
        }

        // Populate supplements using supplement manager
        console.log('PatientManager: Populating supplements...', formData.supplements);
        if (formData.supplements && formData.supplements.length > 0) {
            if (window.supplementManager) {
                console.log('PatientManager: Using supplementManager to populate', formData.supplements);
                window.supplementManager.populateFromData(formData.supplements);
            }
        } else {
            console.log('PatientManager: No supplements in patient data');
        }

        // Populate contraindications
        if (formData.contraindications && formData.contraindications.length > 0) {
            formData.contraindications.forEach(contraindication => {
                const checkbox = document.querySelector(`input[name="contraindications"][value="${contraindication}"]`);
                if (checkbox) {
                    checkbox.checked = true;
                }
            });
        }
    }

    populateBaselineFromProtocol(protocol) {
        // Extract patient data from protocol and populate form
        if (protocol.patient) {
            this.setFormValue('age', protocol.patient.age);
        }

        // Note: Protocol may not have all baseline fields
        // For full baseline, you might need to fetch reports separately
        this.app.showMessage('Protocol loaded. Some baseline fields may need manual entry for modifications.', 'info');
    }

    setFormValue(fieldId, value) {
        const field = document.getElementById(fieldId);
        if (field && value !== null && value !== undefined) {
            field.value = value;
        }
    }
}